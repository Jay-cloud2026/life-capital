# GitHub Pages 배포

공개 소스코드와 정적 프런트엔드만 배포합니다.
개인 `localStorage`·인증키·백업·서버 환경변수는 업로드하지 않습니다.

- GitHub 저장소: `Jay-cloud2026/life-capital`
- 접속 주소: `https://jay-cloud2026.github.io/life-capital/`
- `main` 푸시마다 GitHub Actions가 `npm ci` → 테스트 → 빌드 → Pages 배포를 수행합니다.
- GitHub 저장소 Settings → Pages → Source는 **GitHub Actions**입니다.
- Vite 상대 경로 base로 프로젝트 하위 경로의 JS/CSS·차트·Worker·아이콘을 불러옵니다.
- 런타임 외부 분석/광고/로그인이나 개인 재무정보 전송을 추가하지 않았습니다.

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
온라인 공식 실거래는 [별도 HTTPS Worker](PUBLIC-PROPERTY-API.md)를 배포·검증한 후에만 연결합니다.
Worker 배포와 서버 Secret 설정은 완료했지만 실제 조회에서 기관 오류04가 반환됩니다.
성공 거래 응답을 확인하기 전까지 공개 API URL은 미설정이며 버튼은 비활성화돼 있습니다.
전용 서버를 연결하더라도 방문자 기기의 로컬 포트에 접근하지 않습니다.
KOSIS 온라인 서버 연결은 별도 보류입니다.
