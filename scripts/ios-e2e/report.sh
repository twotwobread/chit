#!/usr/bin/env bash
set -euo pipefail
mkdir -p evidence
result=FAIL
missing=()
for file in entry.png login.png home.png review.png created.png reloaded.png final.png results.xml maestro.log database.txt; do
  if ! find evidence -name "$file" -type f -size +0c | grep -q .; then
    missing+=("$file")
  fi
done
if [[ "$UI" == skipped || "$UI" == cancelled ]]; then
  result='NOT RUN'
elif [[ "$UI" == success && "$DB" == success && ${#missing[@]} == 0 ]]; then
  result=PASS
fi
{
  echo "### iOS Simulator · Expo Go 54 · **$result**"
  echo "검증 커밋 \`$GITHUB_SHA\` · 실행 $GITHUB_RUN_ID / $GITHUB_RUN_ATTEMPT"
  echo
  if [[ -s evidence/device.txt ]]; then cat evidence/device.txt; fi
  echo
  echo "개발 로그인 → 빈 홈 → 오사카 1박 2일 생성 → 마이 방문 후 홈 재조회"
  echo
  echo "화면 검사 $UI · DB 검사 $DB"
  echo
  echo "예상 결과는 Apple 개발 계정 1개, 활성 iOS 세션 1개, 해당 계정이 소유한 여행 1개입니다."
  if [[ -s evidence/database.txt ]]; then
    echo
    echo '~~~'
    cat evidence/database.txt
    echo '~~~'
  fi
  if (( ${#missing[@]} )); then echo "미수집 파일 · ${missing[*]}"; fi
  echo
  echo "외부 OAuth, 영수증, 실기기, 배포 빌드는 제외했습니다."
} | tee evidence/report.md >> "$GITHUB_STEP_SUMMARY"
[[ "$result" == PASS ]]
