# Phase 7 — 통합 검증 및 배포 준비

## 실행 범위

- 기존 Phase 1~2 회귀 테스트 유지.
- 급여·추가근무·성과급·반복 현금흐름, 계정·대출·월별 원장, 시나리오·목표·이벤트,
  수동/CSV 부동산·구매 예산, 은퇴·스트레스·지표의 단위 검증.
- PC·모바일 Chromium에서 모든 메뉴 진입, 실제 입력/저장/백업/복원,
  데모 격리, 정보 가리기, 클라이언트 오류 및 제3자 요청 검사.
- 개발 서버뿐 아니라 `dist` 프로덕션 빌드의 브라우저 통합 테스트.
- TypeScript 검사, 의존성 감사, 저장/보안/계산 제약 검토.

최종 실행 결과는 아래에 기록했습니다.

## 성능 및 안전 보강

- 화면과 차트를 기능별 지연 로딩.
- 목표 역산은 별도 Web Worker로 실행하고 화면 종료/가리기 시 중단.
- 월별 현금 잔액을 재사용하며 대출 금리 경로의 불필요한 정렬 제거.
- 100년 경로·음수 순자산·수치 상한·현금 부족 중단 검증.
- 다중 탭 변경 감지 시 자동 저장 중지; 자동 병합/잠금은 아님.
- 프로덕션 회귀에서 초기 탭 저장이 다른 탭 변경과 경합한 문제를 발견.
  기존 데이터를 읽기만 한 경우 초기 재저장을 생략하고, 매번 저장 전 읽은 원본과 비교하도록 수정.
  두 탭이 준비된 후 한 탭의 수정이 다른 탭의 테마 변경에 덮어써지지 않는지 검증.
- 금액 표시만 반올림, 큰 단위는 조원도 지원. 원 값과 상세 툴팁은 유지.
- 백업 2MB·필드/범위·참조·ID·날짜·스키마 버전 검증.
- JSON·CSV를 실행 코드로 평가하지 않고 React 텍스트로 렌더링.

## 변경 파일

`src/App.tsx`, `src/storage/store.ts`, `src/engines/loan.ts`, `projection.ts`, `salary.ts`,
`scenario.ts`, `src/pages/GoalsPage.tsx`, `RealEstatePage.tsx`,
`src/components/ScenarioChart.tsx`, `FinanceFields.tsx`, `src/lib/format.ts`,
`src/storage/housingValidation.ts`, `src/styles.css`, `src/finance.css`,
`src/workers/goal.worker.ts`, `tests/quality.spec.ts`, 기존 브라우저 테스트,
`playwright.config.ts`, `package.json`, `package-lock.json`, `public/_headers`,
`README.md`, `docs/ARCHITECTURE.md`, `docs/ROADMAP.md`, 이 보고서.

추가 필수 사용자 정보는 없습니다. 공식 API 인증은 미연결로 남겼으며 기본 기능 사용을 막지 않습니다.

## 배포 준비

- `npm run build` 결과 `dist/`를 정적 호스팅 가능.
- `public/_headers`는 Netlify 등 해당 형식을 지원하는 호스트용 보안 헤더 예시.
  다른 호스트는 같은 CSP/프레임 금지/nosniff/referrer 정책을 서버에서 설정해야 함.
- CSP는 프로덕션 JS/Worker를 같은 출처로 제한하고 외부 연결을 허용하지 않음.
  차트의 인라인 스타일을 위해 `style-src 'unsafe-inline'`은 필요.
- HTTPS 사용, `/assets/` 해시 파일만 장기 캐시, HTML은 갱신 확인.
- 개발 서버와 `vite preview`를 공개 서비스 서버로 쓰지 말 것.
- 외부 서버/도메인/유료 API를 생성하거나 공개 배포하지 않았음.
- API 프록시 도입 시 별도 키·호출 제한·정책 검토가 필요.

## 알려진 제약 / 후속 작업

- 모든 브라우저·실기기 Safari·모든 스크린리더를 검증한 것은 아님.
- 공식 세법/4대보험/대출 심사 자동화, 주택 거래 세후 전략/갈아타기 미구현.
- IndexedDB·암호화·원자적 다중 탭 잠금·계정 인증 없음.
- 전체 월별 과거 급여 원장/엔진 재실행/오차 원인별 분해 미구현.
- 자동 근무 시간 배분·다중 목표 공동 최적화·배우자 합산 미구현.
- 몬테카를로·실제 확률 검증·공식 자산 통계 미구현.
- 수익률·주택 가격·은퇴 인출률·부채 경로는 사용자 가정이며 수익·승인·안정성을 보장하지 않음.

## 결과

- `npm test`: **159개 통과 / 12개 테스트 파일**.
- `npm run build`: **TypeScript 검사·프로덕션 빌드 성공**.
- `E2E_PREVIEW=1 npm run test:e2e`: **48개 통과**, PC/모바일 Chromium, 실제 빌드 결과 및 목표 역산 Worker 포함.
- `npm audit --omit=dev`: **보고된 취약점 0개**. 전체 의존성 잠금 갱신 감사도 0개.
- 모든 메뉴 진입 시험에서 **클라이언트 예외·제3자 네트워크 요청 0건**.
- 모바일/PC 화면과 테이블 가로 스크롤 확인. 목표/주택/은퇴 계산에서 미입력·불가능·중단 상태 명시.
- 실행 위치: `/Users/jay/life-capital`, 로컬 개발 접속: `http://127.0.0.1:5173`.

실제 공개 배포·API 인증·실기기 Safari 및 공식 금융기관 수치 대조는 실행하지 않았습니다.
