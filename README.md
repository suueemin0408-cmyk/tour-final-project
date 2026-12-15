# 🇰🇷 대한민국 구석구석 올인원 여행 코스 & 발자국 플래너

- **선택한 Open API:** 한국관광공사_국문 관광정보 서비스_GW (`KorService2`)
- **배포 주소 (GitHub Pages):** https://suueemin0408-cmyk.github.io/tour-final-project/
- **기술 스택:** HTML5, CSS3, Vanilla JavaScript (ES Modules), Kakao Maps SDK, Firebase Authentication, Cloud Firestore

## 주요 구현 기능
1. **회원가입 및 로그인 (Firebase Authentication):** 이메일 유효성 검증, 비밀번호, 사용자 이름을 입력받아 가입하며 로그인 시 상단에 사용자 이름을 표시합니다.
2. **관광정보 통합 탐색 & 반경 3km 주변 맛집·숙소 추천:** 전국 17개 시/도 및 카테고리(관광지, 축제, 음식점, 숙박) 조회와 함께, 특정 장소 기준 `locationBasedList2` API 및 카카오맵 `Circle` 반경 시각화를 통해 주변 3km 이내 맛집·숙박시설을 추천합니다.
3. **나만의 여행 코스 동선 짜기 & 지도 경로 시각화:** 방문 순서를 편집하고 카카오맵 `CustomOverlay`(번호 핀) 및 `Polyline`(이동 경로선)으로 동선을 시각화하며 예상 직선거리를 자동 계산해 Firestore에 저장합니다.
4. **나의 여행 발자국(스탬프) 지도 & 통계:** '가고 싶은 곳'과 '다녀온 곳'을 구분하여 스탬프 지도 핀과 지역 정복 통계를 제공합니다.
5. **실시간 여행자 한줄 팁 공유 게시판:** 상세 소개(`detailCommon2`) 모달 내에서 로그인 사용자 이름으로 방문 팁을 실시간 공유·삭제할 수 있습니다.