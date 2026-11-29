# AFTR. 공개 실거래 조회 서버

## 현재 상태

2026-11-29 Cloudflare Workers 실제 배포와 Production Secret 설정을 완료했습니다.
공개 서버는 `https://aftr-property-api.coco3408-640.workers.dev`입니다.
인증키 설정을 인식하며, 허용하지 않은 Origin은403으로 거절합니다.
실제 매매 조회는 기관 오류 `04: HTTP_ERROR`를 반환했으며 성공한 거래 XML은 아직 받지 못했습니다.
따라서 GitHub Actions의 `PROPERTY_API_URL`은 미설정이고 공개 사이트 조회 버튼도 의도적으로 비활성입니다.
키 재입력이나 무료 서버 재생성은 필요하지 않습니다.
모의 응답 테스트나 Wrangler dry-run을 공식 실거래 수신 성공으로 간주하지 않습니다.

준비 코드 검증:268개 단위/서버 테스트, PC/모바일 브랜드·고급기능46개 테스트,
프로덕션 빌드, Wrangler4.169.1 업로드 dry-run 통과.

## 구조

`GitHub Pages → 전용 HTTPS Worker → 국토교통부 공식 API`

- `cloudflare/property-worker.mjs`: 공개 프록시 및 공유 조회 한도.
- `cloudflare/wrangler.jsonc`: 비밀 없는 배포 설정, SQLite Durable Object 바인딩.
- `scripts/property-common.mjs`: 기존 로컬 프록시와 공유하는 조회변수/기관 오류 처리.
- `src/lib/deployment.ts`: 로컬/공개 API 분리. 공개 사이트는 localhost에 접속하지 않습니다.
- GitHub Actions 변수 `PROPERTY_API_URL`: 공개 Worker의 `/api/property` 주소만 저장합니다.
- **인증키를 `PROPERTY_API_URL`, `VITE_…`, GitHub 소스 또는 프런트엔드에 넣지 않습니다.**

## 계정 생성 후 배포 절차

1. https://dash.cloudflare.com/sign-up 에서 무료 계정을 만들고 이메일을 확인합니다.
   도메인 구매나 유료 Workers 플랜은 필요하지 않습니다.
   무료 한도를 초과하면 요청이 중지되는 Free 플랜으로 진행합니다.
2. 프로젝트에서 공식 Wrangler CLI로 로그인합니다:
   ```sh
   npx wrangler@4 login
   ```
3. 초기 Worker/SQLite Durable Object를 배포합니다. 이 단계는 아직 키가 없어503만 반환합니다.
   ```sh
   npx wrangler@4 deploy --config cloudflare/wrangler.jsonc
   ```
4. Cloudflare 대시보드 → Workers & Pages → `aftr-property-api` → Settings → Variables and Secrets에서
   **Secret** 유형 `DATA_GO_KR_SERVICE_KEY`를 추가하고 **Decoding 인증키**를 입력합니다.
   또는 로컬 터미널의 마스킹 입력을 사용할 수 있습니다:
   ```sh
   npx wrangler@4 secret put DATA_GO_KR_SERVICE_KEY --config cloudflare/wrangler.jsonc
   ```
   키를 채팅·캡처·명령행 인자·GitHub에 올리지 않습니다.
5. 실제 발급된 HTTPS 주소에서 승인된 매매 자료를 최소 횟수로 조회합니다.
   CORS Origin은 `https://jay-cloud2026.github.io`만 허용합니다.
   성공 XML, 키 제거, 오류코드, 한도를 확인합니다.
6. 검증 후 GitHub 저장소의 **Actions variable** `PROPERTY_API_URL`에
   `https://<실제 Worker 주소>/api/property`를 설정하고 Pages를 다시 배포합니다.
   예시 주소를 실제 서비스로 설정하지 않습니다.

## 호출 제한·보안

- HTTPS·고정 공식 호스트/메서드/변수만 허용, 리다이렉트 금지.
- 지역5자리·계약월·페이지·매매/임대 종류 이외 필드는 거절합니다.
- 기본은 승인 확인된 **매매**만 활성화합니다. 전월세는 해당 승인 확인 후 별도로 활성화합니다.
- 15초 타임아웃·응답4MB 상한·DOCTYPE/ENTITY 거절.
- 성공한 공개 자료만10분 캐시하고 기관 오류를 캐시하지 않습니다.
- 기관 자유 텍스트·예외·인증 URL은 로그/브라우저 오류로 내보내지 않습니다.
- 원문에 포함된 디코딩/인코딩 서비스키는 응답과 캐시에서 제거합니다.
- 모든 Worker 인스턴스가 하나의 Durable Object로 호출 한도를 공유합니다.
  캐시 미스에만 전역 초당1회, **이동24시간 최대1,000회**의 기관 호출 시도를 허용합니다.
  기관 오류도 호출 시도에 포함합니다. 설정은1~1,000회로만 낮춰 조정할 수 있습니다.
- 한도 보호 장치를 사용할 수 없으면 fail-closed로503을 반환합니다.
- 개인 자산·급여·대출·백업과 IP를 앱 코드에서 저장하지 않습니다.
  단, 호스팅 제공자는 통신을 처리하며 자체 개인정보/운영 정책이 적용됩니다.
- CORS는 사용자 인증/봇 차단이 아닙니다. 위조 Origin을 이용한 한도 소진은 가능하므로
  공개 이용량이 늘면 Turnstile/WAF 등 추가 남용 방지를 검토해야 합니다.
- Cloudflare 애플리케이션 observability는 기본 비활성화했습니다.
  인증키가 포함되는 외부 요청 URL을 남기는 로깅·tail을 켜지 마세요.

## 무료 플랜 확인 근거

https://developers.cloudflare.com/durable-objects/platform/pricing/

Workers Free는 SQLite Durable Objects를 지원하며 무료 한도 초과 시 해당 작업이 중지됩니다.
무료 한도/조건은 제공자 변경이 가능하므로 배포 시 실제 계정 플랜을 다시 확인합니다.
유료 플랜 전환·결제 수단 등록은 사용자 승인 없이 진행하지 않습니다.

## 기존 기관 오류

2026-11-28 로컬 및 공식 포털 미리보기 모두 `HTTP_ERROR / 04`를 반환했습니다.
2026-11-29 배포 Worker에서도 동일한 기관 오류04를 확인했습니다.
앞선 redirect-error 요청에서 리다이렉트 예외가 관찰돼 현재는 manual 모드로 자동 이동을 막고,
이동 응답 발생 시 상태/HTTPS/동일 출처/동일 경로 여부만 공개합니다. Location과 인증 URL은 공개하지 않습니다.
이는 키가 유효하다는 검증이나 오류 원인 확정을 의미하지 않습니다.
새 서버 배포가 제공기관의 오류를 자동 해결한다는 의미는 아닙니다.
성공 XML을 실제 수신하기 전에는 연결 완료라고 표시하지 않습니다.
