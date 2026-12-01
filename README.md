# 모아스터디카페 카운터 통합 앱 v5.0 (휴대폰 푸시 알림 포함)

## 이번 반영 내역
1. **블랙리스트 등록 링크 변경**: `https://admin.ssamcafe.com/member/memberList.do`로 변경.
2. **🔔 휴대폰 알림 팝업 (Web Push)**:
   - 메신저 상단 `[🔔 알림 켜기]`를 한 번만 눌러두면 다른 근무자가 인수인계·댓글·채팅을 보낼 때 휴대폰 알림 팝업이 뜹니다.
   - 별도 키 발급 없이 첫 실행 시 암호화 키(VAPID)가 자동으로 Upstash Redis에 안전하게 생성·저장됩니다.
   - `[📨 테스트]` 버튼으로 내 폰에서 알림 팝업이 잘 뜨는지 즉시 확인할 수 있습니다.
3. **업로드 주의 (`package.json` + `api/push.js` 포함 필수)**:
   - 압축 푼 파일 전체(`package.json`, `index.html`, `sw.js`, `manifest.json`, `api` 폴더 안의 `push.js`, `feed.js`, `inventory.js`, `exams.js`, `sync.js`)를 모두 GitHub에 올려주세요.
