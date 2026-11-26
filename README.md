# 모아스터디카페 카운터 통합 계산기 (PWA / Vercel 배포용)

스마트폰(갤럭시·아이폰)과 카운터 PC에서 **앱처럼 설치(홈 화면 아이콘, 주소창 없는 전체화면, 오프라인 실행)**할 수 있는 정적 PWA 프로젝트입니다.

## Vercel.com 배포 방법 (무료, 2분 컷)

### 방법 1: GitHub 연동 배포 (가장 추천)
1. 압축을 푼 폴더 안의 파일 6개(`index.html`, `manifest.json`, `sw.js`, `vercel.json`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`)를 새 GitHub 저장소(Repository)에 그대로 업로드합니다.
2. [vercel.com](https://vercel.com)에 로그인(GitHub 계정으로 시작) 후 **Add New → Project** 클릭.
3. 방금 만든 저장소를 **Import** → 별도 설정 변경 없이 **Deploy** 클릭.
4. 10초 뒤 생성되는 `https://프로젝트명.vercel.app` 주소로 폰에서 접속!

### 방법 2: PC 터미널(CLI)로 폴더 바로 올리기
1. 압축을 푼 폴더에서 터미널(PowerShell 또는 CMD)을 엽니다.
2. `npx vercel --prod` 입력 후 로그인하면 즉시 `https://...vercel.app` 주소가 생성됩니다.

## 스마트폰에 앱처럼 설치하기
- **안드로이드(갤럭시) 크롬 / 삼성 인터넷**: 배포된 Vercel 주소로 접속하면 상단에 **[📲 앱 설치]** 버튼이 활성화됩니다. 버튼을 누르면 바로 설치됩니다. (또는 브라우저 메뉴 → **앱 설치**)
- **아이폰(Safari)**: 하단 **공유(□↑)** 버튼 → **홈 화면에 추가**
