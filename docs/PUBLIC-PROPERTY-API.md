# AFTR. 공개 실거래 조회 서버

## 현재 상태

2026-11-29 기존 Cloudflare Worker를 JSON 응답 버전으로 다시 배포했습니다.
공개 서버는 `https://aftr-property-api.coco3408-640.workers.dev`입니다.
Production Secret 바인딩이 있으며, 허용하지 않은 Origin은 403으로 거절합니다.
매매 상세·전월세 모두 실제로 외부 API에서 HTTP 200과 기관 오류 `04: HTTP_ERROR`를 받았습니다. 성공 거래 XML은 아직 받지 못했습니다.
GitHub Pages는 이 서버의 응답 상태와 기관 오류를 표시하며, 성공 데이터가 들어왔을 때만 조회 성공으로 전환됩니다.
키가 없는 직접 요청은 `20`, 무효 시험 키를 사용한 직접 요청은 `30`이었습니다. 따라서 `04`를 키 누락·미등록·승인 실패로 단정할 수 없습니다.

남은 포털 확인: 로그인 → 마이페이지 → 데이터 활용 → Open API에서 [매매 상세 15126468](https://www.data.go.kr/data/15126468/openapi.do), [전월세 15126474](https://www.data.go.kr/data/15126474/openapi.do) 각각의 승인 상태와 호출 한도를 확인하세요. 같은 화면의 API 미리보기에서 `LAWD_CD=11680`, `DEAL_YMD=202609`, `pageNo=1`, `numOfRows=100`으로 확인할 수 있습니다. 같은 오류면 공공데이터포털 문의 또는 국토교통부 담당 부서(053-663-8657)에 요청 시각(KST), 서비스 번호·경로, 지역코드·계약 월, 기관 코드 `04`만 전달하세요.

## 구조

`Cloudflare Pages 또는 GitHub Pages → 전용 HTTPS Worker → 국토교통부 공식 API`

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
5. 실제 발급된 HTTPS 주소에서 승인된 매매·전월세 자료를 최소 횟수로 조회합니다.
   CORS Origin은 운영 주소 `https://aftr-life-capital.pages.dev`와 이전용 `https://jay-cloud2026.github.io`만 허용합니다.
   성공 XML, 키 제거, 오류코드, 한도를 확인합니다.
6. GitHub 저장소의 **Actions variable** `PROPERTY_API_URL`에
   `https://<실제 Worker 주소>/api/property`를 설정하고 Pages를 다시 배포합니다.
   예시 주소를 실제 서비스로 설정하지 않습니다.

## 호출 제한·보안

- HTTPS·고정 공식 호스트/메서드/변수만 허용, 리다이렉트 금지.
- 지역5자리·계약월·페이지·매매/임대 종류 이외 필드는 거절합니다.
- 배포 설정은 매매와 전월세 경로만 활성화합니다. 실제 접근 승인 여부는 각 기관 응답으로 확인합니다.
- 15초 타임아웃·응답4MB 상한·DOCTYPE/ENTITY 거절.
- 파싱·검증에 성공한 공개 JSON만 최근 월 10분, 과거 월 24시간 캐시합니다. 기관 오류는 캐시하지 않습니다.
- 브라우저에 최근 성공 페이지 48개까지 저장합니다. 이미 조회한 조건은 캐시를 먼저 표시하며 새로고침이 실패해도 유지합니다.
  첫 방문은 자동 호출하지 않습니다. 이후 방문은 마지막 조회가 오래됐을 때만 재확인합니다.
- 기관 자유 텍스트·예외·인증 URL은 로그/브라우저 오류로 내보내지 않습니다.
- XML은 서버에서 검증하고 허용된 거래 필드만 JSON으로 공개합니다. 키·원문 XML은 반환하지 않습니다.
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

## 지역 및 가격 비교 범위

- 시·군·구 목록 출처: [행정표준코드관리시스템 법정동 전체 자료](https://www.code.go.kr/stdcode/regCodeL.do), 2026-11-25 스냅샷. 전체 다운로드 ZIP으로 `python3 scripts/import-property-regions.py <ZIP>`을 실행하면 목록을 갱신합니다. 과거에 폐지된 코드는 직접 입력할 수 있습니다.
- 동탄은 2026년 2월부터 동탄구 `41597`, 그 전에는 구 화성시 `41590`을 사용합니다. 양쪽 모두 공식 법정동 이름이 일치하는 행만 포함합니다. 표 위 API 전체 건수는 요청 코드의 페이지 확인용입니다.
- 조회·검색은 지역, 계약 월과 페이지 단위입니다. 전국 일괄 수집, 조회하지 않은 월의 그래프 보간, 전용면적을 섞은 가격 집계는 하지 않습니다. 전년 비교는 동일 달 범위의 전체 페이지를 확보했을 때만 계산합니다.
- 관심 아파트에 저장한 가격은 로컬 재무 데이터에 명시적으로 추가한 스냅샷입니다. 공식 응답 정정 시 다시 조회하고 저장할 수 있습니다.
