# AFTR. 사이트 배포

공개 소스코드와 정적 프런트엔드만 배포합니다.
개인 `localStorage`·인증키·백업·서버 환경변수는 업로드하지 않습니다.

- GitHub 저장소: `Jay-cloud2026/life-capital`
- 새 주소: `https://aftr-life-capital.pages.dev/` (Cloudflare Pages)
- 기존 주소: `https://jay-cloud2026.github.io/life-capital/` (이전 확인 동안 유지)
- `main` 푸시마다 GitHub Actions가 `npm ci` → 테스트 → 빌드를 수행하고 같은 정적 빌드를 두 사이트에 배포합니다. Cloudflare 전용 자격증명이 없으면 GitHub Pages만 배포됩니다.
- GitHub 저장소 Settings → Pages → Source는 **GitHub Actions**입니다.
- Vite 상대 경로 base로 프로젝트 하위 경로의 JS/CSS·차트·Worker·아이콘을 불러옵니다.
- 런타임 외부 분석/광고/로그인이나 개인 재무정보 전송을 추가하지 않았습니다.

## Cloudflare 자동 배포 설정

Cloudflare Pages의 Direct Upload 프로젝트 `aftr-life-capital`을 사용합니다. Cloudflare는 GitHub Actions에서 빌드한 정적 파일을 받으며 별도 Pages Functions나 유료 플랜이 필요하지 않습니다.

1. [Cloudflare API Tokens](https://dash.cloudflare.com/profile/api-tokens) → **Create Token → Create Custom Token**에서 권한을 **Account → Cloudflare Pages → Edit**, 계정 범위를 AFTR. 프로젝트가 있는 계정 하나로 설정합니다.
2. [GitHub Actions Secrets](https://github.com/Jay-cloud2026/life-capital/settings/secrets/actions)에서 **New repository secret**을 눌러 `CLOUDFLARE_PAGES_API_TOKEN` 이름으로 등록합니다. 계정 ID는 Actions 변수 `CLOUDFLARE_PAGES_ACCOUNT_ID`를 씁니다.
3. [Deploy AFTR. to Pages](https://github.com/Jay-cloud2026/life-capital/actions/workflows/pages.yml)에서 `main`으로 **Run workflow**를 실행하거나 다음 `main` 푸시를 기다립니다.

이 토큰은 사이트 배포 전용입니다. 공공데이터포털 키는 기존 Worker의 Secret에 보관합니다.

## 새 주소로 저장 데이터 이전

1. 같은 브라우저에서 **기존 GitHub Pages → 설정 → 백업 및 복원 → 암호로 보호하는 백업 · 복원 → 실제 데이터 암호화 백업**을 선택합니다.
2. 새 Cloudflare Pages에서 **설정 → 암호로 보호하는 백업 · 복원 → 암호화 백업 복원**을 선택하고 같은 암호와 파일을 사용합니다. 복원 확인 창에서 기록 수를 확인한 뒤 승인합니다.
3. 새 주소에서 저장한 자산·급여·관심 단지를 확인합니다. 새 주소에 이미 기록이 있으면 복원 전에 그 주소에서도 별도로 백업하세요. 복원은 병합이 아니라 교체입니다.

두 주소의 브라우저 저장공간은 별개입니다. 서버에서 개인 데이터를 복사하거나 자동 동기화하지 않습니다.

## 데이터·계산 주의

온라인 주소와 `http://127.0.0.1:5173`은 서로 다른 브라우저 저장공간입니다.
기존 실제 기록이 온라인으로 자동 복사되지 않습니다.
옮길 때는 로컬 앱에서 백업을 내려받아 온라인 앱에서 확인 후 복원하세요.
가능하면 암호화 백업을 사용하고, 개인 백업은 GitHub에 올리지 마세요.

GitHub Pages는 같은 계정의 프로젝트 사이트끼리 origin 저장공간을 공유합니다.
다른 프로젝트 코드도 신뢰할 수 있는 계정에서만 이 앱에 실제 정보를 입력하세요.
민감한 실사용을 늘릴 때는 전용 도메인/origin과 추가 저장 암호화를 검토해야 합니다.
localStorage 자체는 평문이며 금액 숨기기는 암호화가 아닙니다.

공공데이터/KOSIS 로컬 프록시는 Pages에 배포하지 않습니다.
두 온라인 사이트의 공식 실거래는 Actions 변수 `PROPERTY_API_URL`에 설정된 [별도 HTTPS Worker](PUBLIC-PROPERTY-API.md)를 호출합니다.
기관 오류 `04`가 발생했던 운영 Worker에서 2026-11-30 실제 매매·전월세 자료를 다시 확인했습니다. 연결 진단은 설정 메뉴에서 확인할 수 있습니다.
온라인 페이지는 방문자 기기의 로컬 포트에 접근하지 않습니다.
KOSIS 온라인 서버 연결은 별도 보류입니다.
