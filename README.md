# 미션보드

관리자용 미션 점수 기록 웹앱입니다. 체험 모드에서는 가상 정보만 입력하세요. 브라우저를 새로고침하면 체험 기록은 사라집니다.

## Google Sheets

1. [비공개 스프레드시트](https://sheets.new)를 만들고 **확장 프로그램 → Apps Script**를 엽니다.
2. 기본 코드를 [Sheet.gs](./Sheet.gs) 내용으로 교체하고 저장합니다. 함수 목록에서 setup을 실행하고 권한을 승인합니다.
3. 프로젝트 설정의 스크립트 속성에서 key 값을 복사합니다. 이 값이 SHEET_SECRET입니다.
4. **배포 → 새 배포 → 웹 앱**에서 실행 사용자를 본인, 액세스 권한을 모든 사용자로 설정합니다. 발급된 /exec 주소가 SHEET_URL입니다. 웹 앱은 비밀키를 검사합니다. 시트 자체는 공유하지 마세요.

## Vercel

[Vercel에서 가져오기](https://vercel.com/new/import?s=https%3A%2F%2Fgithub.com%2Fnkxwert%2Fturtle-system)에서 Next.js 프로젝트에 아래 환경 변수를 등록하고 Deploy를 누릅니다. 값을 GitHub에 올리지 마세요.

- ADMIN_PASSWORD — 관리자 전용 긴 무작위 비밀번호
- SHEET_SECRET — 위 key 값
- SHEET_URL — 위 웹 앱 주소

## 운영

점수 시트 첫 행에서 미션 이름을 변경할 수 있습니다. 미션 추가는 합계 열 바로 앞에 열을 삽입하고 이름을 입력하세요. 구조 변경은 행사 전에 마치세요. 학번은 고유 식별자입니다. 점수 수정은 앱에서 진행하세요. 관리자 로그인은 8시간 유지됩니다.

로컬 실행은 npm ci 후 npm run dev로 시작합니다. 실제 연동은 .env.local에 같은 환경 변수를 설정합니다.
