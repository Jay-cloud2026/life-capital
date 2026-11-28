# KOSIS 공식 수치 자동 조회

2026-11-28 공식 개발가이드에서 확인:
https://kosis.kr/openapi/devGuide/devGuide_0201List.do

고정 엔드포인트 `https://kosis.kr/openapi/statisticsData.do?method=getList`,
발급 인증키, `format=json`, `jsonVD=Y`를 사용합니다.
키가 제공되지 않아 실제 응답 연결 검증은 미실시이며 모의 응답 검증만 수행했습니다.

```sh
KOSIS_API_KEY='발급받은 키' KOSIS_PROFILES_JSON='확인한 프로필 JSON 배열' npm run statistics:proxy
```

프로필에는 다음 필드가 필요합니다. 데이터 ID·금액 예시는 가짜 공식 자료로
오해할 수 있어 제공하지 않습니다. 공식 통계표에서 직접 확인하세요.

- `id`: 공개 프로필ID (영문/숫자/하이픈/밑줄,50자 이내)
- `name`, `group`: 정확한 통계표/개인 또는 가구 집단 명칭
- `population`: `individual` 또는 `household`
- `statistic`: `mean` 또는 `median` (순자산 지표만)
- `referenceDate`, `publishedDate`: 실제 자산 기준일·발표일
- `expectedItemName`, `unitLabel`: 공식 응답 `ITM_NM`, `UNIT_NM`와 일치하는 값
- `wonMultiplier`: 원 단위 환산배수 (1/1000/10000/1000000/100000000)
- `query`: 공식 `orgId`, `tblId`, `itmId`, 필요한 `objL1`~`objL8`,
  `prdSe`, `startPrdDe`, `endPrdDe` (마지막 두 값은 동일 기준기간)

정확한 한 행만 반환되도록 기간·집단·항목을 선택해야 합니다.
0건/복수행·결측/비공개값·단위/항목/기간 불일치는 거절합니다.
평균·중앙값·개인/가구 의미는 서버 프로필 구성자가 원문을 확인해야 하며
API 연결 자체가 의미 검증을 대신하지 않습니다.

`127.0.0.1:8788`에만 바인딩하며 앱 5173/미리보기4173만 브라우저 출처로 허용합니다.
브라우저 요청은 등록한 공개 프로필 ID뿐이며 임의 URL·조회 파라미터를 받지 않습니다.
15초/2MB 제한, 리다이렉트 금지, 초당1회·1시간 캐시를 적용합니다.
개인 금융정보는 서버로 보내지 않습니다. 공개 배포용 인증/운영 서버가 아닙니다.
