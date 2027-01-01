#!/usr/bin/env bash
# 一键创建 GitHub 仓库、推送源码并发布当前版本为正式 Release（含已验证安装包）。
# 用法：GITHUB_TOKEN=ghp_xxx bash scripts/publish-github.sh
# 需要具备 repo（含创建仓库与 Release）权限的 Personal Access Token。
set -euo pipefail

cd "$(dirname "$0")/.."

if [ -z "${GITHUB_TOKEN:-}" ]; then
  echo "错误：请先设置 GITHUB_TOKEN（需要 repo 权限的 Personal Access Token）" >&2
  exit 1
fi

API="https://api.github.com"
AUTH="Authorization: Bearer ${GITHUB_TOKEN}"
OWNER="${OWNER:-$(curl -fsS -H "$AUTH" "$API/user" | python3 -c 'import json,sys;print(json.load(sys.stdin)["login"])')}"
REPO="${REPO:-tvbox-desktop}"
VERSION="$(python3 -c 'import json;print(json.load(open("package.json"))["version"])')"
TAG="v${VERSION}"

echo "==> 目标仓库：${OWNER}/${REPO}，版本：${TAG}"

# 1. 创建公开仓库（若已存在则复用）
HTTP=$(curl -sS -o /tmp/tvbox-repo.json -w '%{http_code}' -X POST "$API/user/repos" \
  -H "$AUTH" -H 'Accept: application/vnd.github+json' \
  -d "{\"name\":\"${REPO}\",\"private\":false,\"auto_init\":false,\"description\":\"TVBox Desktop — 兼容 TVBox / CatVod 配置格式的桌面客户端\"}")
if [ "$HTTP" = "201" ]; then
  echo "==> 仓库已创建"
elif [ "$HTTP" = "422" ]; then
  echo "==> 仓库已存在，继续推送"
else
  echo "创建仓库失败（HTTP ${HTTP}）：" >&2
  cat /tmp/tvbox-repo.json >&2
  exit 1
fi

# 2. 初始化本地 Git 并推送（.gitignore 已排除 node_modules / dist / 大截图）
if [ ! -d .git ]; then
  git init -q
fi
git remote remove origin 2>/dev/null || true
git remote add origin "https://github.com/${OWNER}/${REPO}.git"
git add -A
if ! git diff --cached --quiet; then
  git -c user.name="TVBox Desktop" -c user.email="dev@tvbox-desktop.local" commit -q -m "Release ${TAG}: TVBox Desktop ${VERSION}"
fi
git branch -M main
git tag -f "$TAG"
AUTH_HEADER="$(printf 'x-access-token:%s' "$GITHUB_TOKEN" | base64 -w0)"
git -c "http.extraheader=AUTHORIZATION: basic ${AUTH_HEADER}" push -q -u origin main
git -c "http.extraheader=AUTHORIZATION: basic ${AUTH_HEADER}" push -q -f origin "$TAG"
echo "==> 源码与标签已推送"

# 3. 创建正式 Release（若已存在则复用）
BODY_FILE="$(mktemp)"
python3 -c '
import json, sys
body = open("RELEASE_NOTES.md", encoding="utf-8").read()
print(json.dumps({"tag_name": sys.argv[1], "name": "TVBox Desktop " + sys.argv[2], "body": body, "draft": False, "prerelease": False}))
' "$TAG" "$VERSION" > "$BODY_FILE"
HTTP=$(curl -sS -o /tmp/tvbox-release.json -w '%{http_code}' -X POST "$API/repos/${OWNER}/${REPO}/releases" \
  -H "$AUTH" -H 'Accept: application/vnd.github+json' --data-binary @"$BODY_FILE")
rm -f "$BODY_FILE"
if [ "$HTTP" = "201" ]; then
  echo "==> Release 已创建"
elif [ "$HTTP" = "422" ]; then
  curl -fsS -H "$AUTH" "$API/repos/${OWNER}/${REPO}/releases/tags/${TAG}" > /tmp/tvbox-release.json
  echo "==> Release 已存在，继续上传附件"
else
  echo "创建 Release 失败（HTTP ${HTTP}）：" >&2
  cat /tmp/tvbox-release.json >&2
  exit 1
fi

UPLOAD_URL="$(python3 -c 'import json;print(json.load(open("/tmp/tvbox-release.json"))["upload_url"].split("{")[0])')"

# 4. 上传本地已验证的 Windows 安装包
for ASSET in "dist/TVBox-Desktop-Setup-${VERSION}.exe" "dist/TVBox-Desktop-${VERSION}-portable-win-x64.zip"; do
  if [ -f "$ASSET" ]; then
    NAME="$(basename "$ASSET")"
    echo "==> 上传 ${NAME} ..."
    curl -fsS -X POST "${UPLOAD_URL}?name=${NAME}" \
      -H "$AUTH" -H 'Accept: application/vnd.github+json' \
      -H 'Content-Type: application/octet-stream' \
      --data-binary @"$ASSET" > /dev/null
  else
    echo "提示：未找到 ${ASSET}，跳过（GitHub Actions 会自动构建并补传）" >&2
  fi
done

echo "完成：https://github.com/${OWNER}/${REPO}/releases/tag/${TAG}"
