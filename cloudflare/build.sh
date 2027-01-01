#!/bin/sh
# wrangler deploy 가 배포 직전에 실행한다. (wrangler.jsonc 의 build.command)
set -eu
cd "$(dirname "$0")"

# 공개할 화면 파일만 public 폴더로 모은다.
rm -rf public
mkdir public
cp ../*.html public/
cp -r ../css ../js ../images public/

cp ../api/lesson.py src/lesson.py

# pyproject.toml 에 적은 라이브러리를 Workers용으로 받는다.
command -v uv >/dev/null 2>&1 || python3 -m pip install --quiet uv
if command -v uv >/dev/null 2>&1; then uv run pywrangler sync; else python3 -m uv run pywrangler sync; fi
