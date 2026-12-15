import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  updateProfile,
  signOut,
  onAuthStateChanged,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore,
  collection,
  addDoc,
  getDoc,
  getDocs,
  doc,
  setDoc,
  deleteDoc,
  query,
  where,
  orderBy,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// ==================== 1. API 및 Firebase 설정 ====================
const TOUR_SERVICE_KEY = "8fd6ccc3ec510b319f553c80067885d7edd9baa4f340a5047e316b7805615709";
const BASE_URL = "https://apis.data.go.kr/B551011/KorService2";

const firebaseConfig = {
  apiKey: "AIzaSyAXRbGIdgLX6HEiACols8qnORpTo-g59N8",
  authDomain: "tour-final-project.firebaseapp.com",
  projectId: "tour-final-project",
  storageBucket: "tour-final-project.firebasestorage.app",
  messagingSenderId: "433372624289",
  appId: "1:433372624289:web:b4f09e47d0891d11cec7e0",
  measurementId: "G-GQ54GYKXXE"
};
// ===============================================================

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const CONTENT_TYPE_MAP = {
  "12": "관광지",
  "15": "축제/공연",
  "39": "음식점",
  "32": "숙박시설",
};

let currentUser = null;
let currentUserName = "";
let isSignupMode = false;
let currentContentType = "12";
let lastSearchItems = [];
let draftCourse = [];
let activeDetailContentId = null;

// 탐색 지도 그래픽 객체
let searchMarkers = [];
let courseOverlays = [];
let coursePolyline = null;
let nearbyCircle = null;
let activeInfoWindow = null;

// 발자국 지도 그래픽 객체
let fpOverlays = [];

function toHttps(url) {
  if (!url) return "";
  return url.replace(/^http:\/\//i, "https://");
}

function calcDistanceKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

// ==================== 2. 카카오지도 초기화 (탐색용 + 발자국용) ====================
let map = null;
let fpMap = null;

try {
  if (typeof kakao !== "undefined" && kakao.maps) {
    map = new kakao.maps.Map(document.getElementById("map"), {
      center: new kakao.maps.LatLng(36.35, 127.85),
      level: 12,
    });
    fpMap = new kakao.maps.Map(document.getElementById("fp-map"), {
      center: new kakao.maps.LatLng(36.35, 127.85),
      level: 12,
    });
  }
} catch (e) {
  console.error("카카오지도 초기화 실패:", e);
}

function clearMapGraphics() {
  searchMarkers.forEach((m) => m.setMap(null));
  searchMarkers = [];
  courseOverlays.forEach((o) => o.setMap(null));
  courseOverlays = [];
  if (coursePolyline) {
    coursePolyline.setMap(null);
    coursePolyline = null;
  }
  if (nearbyCircle) {
    nearbyCircle.setMap(null);
    nearbyCircle = null;
  }
  if (activeInfoWindow) activeInfoWindow.close();
}

function renderSearchMarkers(items, badgeText = "📍 검색 결과 마커 표시 중", centerCircle = null) {
  if (!map) return;
  clearMapGraphics();
  document.getElementById("map-mode-badge").textContent = badgeText;

  if (centerCircle) {
    nearbyCircle = new kakao.maps.Circle({
      center: new kakao.maps.LatLng(centerCircle.lat, centerCircle.lng),
      radius: 3000,
      strokeWeight: 2,
      strokeColor: "#d97706",
      strokeOpacity: 0.85,
      fillColor: "#fef3c7",
      fillOpacity: 0.35,
    });
    nearbyCircle.setMap(map);
  }

  const bounds = new kakao.maps.LatLngBounds();
  let count = 0;

  items.forEach((item) => {
    const lat = parseFloat(item.mapy);
    const lng = parseFloat(item.mapx);
    if (!lat || !lng) return;

    const pos = new kakao.maps.LatLng(lat, lng);
    const marker = new kakao.maps.Marker({ map, position: pos });
    searchMarkers.push(marker);

    const iw = new kakao.maps.InfoWindow({
      content: `<div style="padding:8px 10px;font-size:13px;max-width:220px;">
        <strong>${item.title}</strong><br/>
        <span style="color:#475569;">${item.addr1 || ""}</span>
      </div>`,
      removable: true,
    });

    kakao.maps.event.addListener(marker, "click", () => {
      if (activeInfoWindow) activeInfoWindow.close();
      iw.open(map, marker);
      activeInfoWindow = iw;
    });

    bounds.extend(pos);
    count++;
  });

  if (centerCircle) {
    map.setLevel(6);
    map.setCenter(new kakao.maps.LatLng(centerCircle.lat, centerCircle.lng));
  } else if (count > 0) {
    map.setBounds(bounds);
  }
}

function renderCourseOnMap() {
  if (!map) return;
  clearMapGraphics();
  document.getElementById("map-mode-badge").textContent = `🧭 여행 코스 경로 (${draftCourse.length}곳 연결)`;

  if (draftCourse.length === 0) return;

  const linePath = [];
  const bounds = new kakao.maps.LatLngBounds();

  draftCourse.forEach((stop, idx) => {
    const lat = parseFloat(stop.mapy);
    const lng = parseFloat(stop.mapx);
    if (!lat || !lng) return;

    const pos = new kakao.maps.LatLng(lat, lng);
    linePath.push(pos);
    bounds.extend(pos);

    const overlay = new kakao.maps.CustomOverlay({
      map,
      position: pos,
      content: `<div class="map-pin">${idx + 1}. ${stop.title}</div>`,
      yAnchor: 1.3,
    });
    courseOverlays.push(overlay);
  });

  if (linePath.length >= 2) {
    coursePolyline = new kakao.maps.Polyline({
      path: linePath,
      strokeWeight: 5,
      strokeColor: "#ef4444",
      strokeOpacity: 0.85,
      strokeStyle: "shortdash",
    });
    coursePolyline.setMap(map);
  }

  if (linePath.length === 1) {
    map.setLevel(5);
    map.setCenter(linePath[0]);
  } else if (linePath.length >= 2) {
    map.setBounds(bounds);
  }
}

// ==================== 3. 관광정보 API 조회 (기본 + 반경 3km 주변 추천) ====================
async function fetchTourList() {
  const statusEl = document.getElementById("status-text");
  const areaCode = document.getElementById("filter-area").value;
  const keyword = document.getElementById("search-keyword").value.trim();

  document.getElementById("nearby-banner").classList.add("hidden");
  statusEl.textContent = "관광정보를 불러오는 중...";

  const endpoint = keyword ? "searchKeyword2" : "areaBasedList2";
  const params = new URLSearchParams({
    MobileOS: "ETC",
    MobileApp: "AllInOneTour",
    _type: "json",
    contentTypeId: currentContentType,
    numOfRows: "40",
    pageNo: "1",
  });

  if (areaCode) params.append("areaCode", areaCode);
  if (keyword) params.append("keyword", keyword);

  const url = `${BASE_URL}/${endpoint}?serviceKey=${TOUR_SERVICE_KEY}&${params.toString()}`;

  try {
    const res = await fetch(url);
    const data = await res.json();
    const rawItems = data?.response?.body?.items?.item || [];
    lastSearchItems = Array.isArray(rawItems) ? rawItems : [rawItems];

    statusEl.textContent = `[${CONTENT_TYPE_MAP[currentContentType]}] 검색 결과: ${lastSearchItems.length}건`;
    renderTourCards(lastSearchItems);
    renderSearchMarkers(lastSearchItems);
  } catch (err) {
    console.error(err);
    statusEl.textContent = "데이터 조회 실패: API 인증키(Encoding 키) 또는 네트워크를 확인해 주세요.";
  }
}

// 기능 2: 선택한 장소 반경 3km 내 음식점(39)·숙박(32) 추천 (locationBasedList2)
async function fetchNearbyPlaces(centerItem) {
  const lat = parseFloat(centerItem.mapy);
  const lng = parseFloat(centerItem.mapx);
  if (!lat || !lng) {
    alert("좌표 정보가 없어 주변 탐색을 할 수 없습니다.");
    return;
  }

  const statusEl = document.getElementById("status-text");
  const banner = document.getElementById("nearby-banner");
  banner.classList.remove("hidden");
  document.getElementById("nearby-banner-text").textContent = `⭕ '${centerItem.title}' 반경 3km 내 맛집·숙소`;
  statusEl.textContent = "반경 3km 이내 음식점 및 숙박시설을 검색 중...";

  const params = new URLSearchParams({
    MobileOS: "ETC",
    MobileApp: "AllInOneTour",
    _type: "json",
    mapX: String(lng),
    mapY: String(lat),
    radius: "3000",
    numOfRows: "60",
    pageNo: "1",
  });

  try {
    const res = await fetch(`${BASE_URL}/locationBasedList2?serviceKey=${TOUR_SERVICE_KEY}&${params.toString()}`);
    const data = await res.json();
    const rawItems = data?.response?.body?.items?.item || [];
    const list = Array.isArray(rawItems) ? rawItems : [rawItems];

    // 음식점(39)과 숙박시설(32)만 필터링
    const nearbyFiltered = list.filter((it) => ["39", "32"].includes(String(it.contenttypeid)));
    statusEl.textContent = `반경 3km 추천 음식점·숙박: 총 ${nearbyFiltered.length}곳`;
    renderTourCards(nearbyFiltered);
    renderSearchMarkers(nearbyFiltered, `⭕ '${centerItem.title}' 반경 3km 맛집·숙소`, { lat, lng });
  } catch (err) {
    console.error(err);
    statusEl.textContent = "주변 장소 조회 중 오류가 발생했습니다.";
  }
}

function renderTourCards(items) {
  const listEl = document.getElementById("tour-list");
  listEl.innerHTML = "";

  if (items.length === 0) {
    listEl.innerHTML = `<div class="empty-box">조건에 맞는 정보가 없습니다. 다른 지역이나 키워드로 검색해 보세요.</div>`;
    return;
  }

  items.forEach((item) => {
    const card = document.createElement("div");
    card.className = "tour-card";
    const safeImg = toHttps(item.firstimage);
    const typeName = CONTENT_TYPE_MAP[String(item.contenttypeid)] || "관광정보";

    card.innerHTML = `
      ${safeImg ? `<img src="${safeImg}" alt="${item.title}" loading="lazy" />` : `<div class="no-img">제공 이미지 없음</div>`}
      <span class="card-tag">${typeName}</span>
      <div class="card-title">${item.title}</div>
      <div class="card-info">📍 ${item.addr1 || "주소 정보 없음"}</div>
      <div class="card-actions">
        <button class="btn btn-secondary btn-sm" data-act="detail">📖 소개·팁</button>
        <button class="btn btn-warning btn-sm" data-act="nearby">⭕ 주변 3km</button>
        <button class="btn btn-outline btn-sm" style="color:#1d6fd1;border-color:#1d6fd1;" data-act="footprint">👣 발자국</button>
        <button class="btn btn-primary btn-sm" data-act="add-course">➕ 코스</button>
      </div>
    `;

    card.querySelector('[data-act="detail"]').addEventListener("click", () => openDetailModal(item));
    card.querySelector('[data-act="nearby"]').addEventListener("click", () => fetchNearbyPlaces(item));
    card.querySelector('[data-act="footprint"]').addEventListener("click", () => saveFootprint(item));
    card.querySelector('[data-act="add-course"]').addEventListener("click", () => addStopToCourse(item));
    listEl.appendChild(card);
  });
}

// ==================== 4. 상세 소개 + 기능 4(실시간 여행자 한줄 팁 공유) ====================
async function openDetailModal(item) {
  activeDetailContentId = String(item.contentid);
  const modal = document.getElementById("detail-modal");
  document.getElementById("detail-title").textContent = item.title;
  document.getElementById("detail-addr").textContent = `📍 주소: ${item.addr1 || "정보 없음"} ${item.addr2 || ""}`;
  document.getElementById("detail-tel").textContent = `📞 연락처: ${item.tel || "정보 없음"}`;
  const overviewEl = document.getElementById("detail-overview");
  overviewEl.textContent = "상세 소개 정보를 불러오는 중...";

  const imgEl = document.getElementById("detail-img");
  const safeImg = toHttps(item.firstimage);
  if (safeImg) {
    imgEl.src = safeImg;
    imgEl.classList.remove("hidden");
  } else {
    imgEl.classList.add("hidden");
  }

  modal.classList.remove("hidden");
  loadTipsForPlace(activeDetailContentId);

  const params = new URLSearchParams({
    MobileOS: "ETC",
    MobileApp: "AllInOneTour",
    _type: "json",
    contentId: activeDetailContentId,
  });

  try {
    const res = await fetch(`${BASE_URL}/detailCommon2?serviceKey=${TOUR_SERVICE_KEY}&${params.toString()}`);
    const data = await res.json();
    const detail = data?.response?.body?.items?.item?.[0];
    overviewEl.innerHTML = detail?.overview || "등록된 상세 소개 내용이 없습니다.";
  } catch {
    overviewEl.textContent = "상세 소개를 불러오지 못했습니다.";
  }
}

async function loadTipsForPlace(contentId) {
  const listEl = document.getElementById("tips-list");
  listEl.innerHTML = `<div class="status-text">한줄 팁 불러오는 중...</div>`;

  try {
    const q = query(collection(db, "tips"), where("contentid", "==", contentId));
    const snap = await getDocs(q);
    const tips = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    tips.sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));

    listEl.innerHTML = "";
    if (tips.length === 0) {
      listEl.innerHTML = `<div class="status-text">아직 등록된 한줄 팁이 없습니다. 첫 번째 팁을 남겨보세요!</div>`;
      return;
    }

    tips.forEach((tip) => {
      const row = document.createElement("div");
      row.className = "tip-item";
      const isMine = currentUser && currentUser.uid === tip.uid;
      const dateStr = (tip.createdAt || "").slice(0, 10);

      row.innerHTML = `
        <div>
          <span class="tip-author">${tip.userName || "여행자"}</span>
          <span>${tip.text}</span>
          <span class="tip-date">${dateStr}</span>
        </div>
        ${isMine ? `<button class="btn btn-danger btn-sm">삭제</button>` : ""}
      `;

      if (isMine) {
        row.querySelector("button").addEventListener("click", async () => {
          await deleteDoc(doc(db, "tips", tip.id));
          loadTipsForPlace(contentId);
        });
      }
      listEl.appendChild(row);
    });
  } catch (err) {
    console.error(err);
    listEl.innerHTML = `<div class="status-text">팁을 불러올 수 없습니다. (Firestore 보안 규칙 확인 필요)</div>`;
  }
}

document.getElementById("tip-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!currentUser) {
    alert("한줄 팁을 작성하려면 먼저 로그인해 주세요.");
    openAuthModal(false);
    return;
  }
  const input = document.getElementById("tip-input");
  const text = input.value.trim();
  if (!text || !activeDetailContentId) return;

  await addDoc(collection(db, "tips"), {
    contentid: activeDetailContentId,
    uid: currentUser.uid,
    userName: currentUserName || currentUser.displayName || "여행자",
    text,
    createdAt: new Date().toISOString(),
  });

  input.value = "";
  loadTipsForPlace(activeDetailContentId);
});

// ==================== 5. 기능 1: 나만의 여행 코스 동선 빌더 ====================
function addStopToCourse(item) {
  if (!item.mapx || !item.mapy) {
    alert("좌표 정보가 없는 장소는 지도 경로에 추가할 수 없습니다.");
    return;
  }
  if (draftCourse.some((s) => String(s.contentid) === String(item.contentid))) {
    alert("이미 현재 여행 코스에 포함된 장소입니다.");
    return;
  }

  draftCourse.push({
    contentid: String(item.contentid),
    contenttypeid: String(item.contenttypeid || currentContentType),
    title: item.title || "",
    addr1: item.addr1 || "",
    mapx: String(item.mapx),
    mapy: String(item.mapy),
    memo: "",
  });

  renderDraftCourse();
  renderCourseOnMap();
}

function getTotalCourseDistance() {
  let total = 0;
  for (let i = 0; i < draftCourse.length - 1; i++) {
    const a = draftCourse[i];
    const b = draftCourse[i + 1];
    total += calcDistanceKm(parseFloat(a.mapy), parseFloat(a.mapx), parseFloat(b.mapy), parseFloat(b.mapx));
  }
  return total.toFixed(1);
}

function renderDraftCourse() {
  const listEl = document.getElementById("draft-list");
  document.getElementById("draft-count").textContent = String(draftCourse.length);
  document.getElementById("draft-distance").textContent = getTotalCourseDistance();

  if (draftCourse.length === 0) {
    listEl.innerHTML = `<div class="empty-draft">가운데 목록에서 <strong>[+ 코스]</strong>를 눌러<br />나만의 여행 동선을 만들어 보세요!</div>`;
    return;
  }

  listEl.innerHTML = "";
  draftCourse.forEach((stop, idx) => {
    const typeName = CONTENT_TYPE_MAP[stop.contenttypeid] || "장소";
    const div = document.createElement("div");
    div.className = "draft-item";
    div.innerHTML = `
      <div class="draft-top">
        <span class="step-num">${idx + 1}</span>
        <span class="draft-title">[${typeName}] ${stop.title}</span>
      </div>
      <div class="draft-addr">${stop.addr1}</div>
      <input type="text" class="draft-memo" placeholder="방문 메모 (예: 점심 식사, 사진 스팟)" value="${stop.memo || ""}" />
      <div class="draft-controls">
        <button class="btn btn-secondary btn-sm" data-move="-1" ${idx === 0 ? "disabled" : ""}>▲</button>
        <button class="btn btn-secondary btn-sm" data-move="1" ${idx === draftCourse.length - 1 ? "disabled" : ""}>▼</button>
        <button class="btn btn-danger btn-sm" data-del="1">삭제</button>
      </div>
    `;

    div.querySelector(".draft-memo").addEventListener("input", (e) => {
      draftCourse[idx].memo = e.target.value;
    });
    div.querySelectorAll("[data-move]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = idx + Number(btn.dataset.move);
        if (target < 0 || target >= draftCourse.length) return;
        [draftCourse[idx], draftCourse[target]] = [draftCourse[target], draftCourse[idx]];
        renderDraftCourse();
        renderCourseOnMap();
      });
    });
    div.querySelector("[data-del]").addEventListener("click", () => {
      draftCourse.splice(idx, 1);
      renderDraftCourse();
      renderCourseOnMap();
    });
    listEl.appendChild(div);
  });
}

async function saveCourseToFirestore() {
  if (!currentUser) {
    alert("여행 코스를 저장하려면 먼저 로그인해 주세요.");
    openAuthModal(false);
    return;
  }
  if (draftCourse.length === 0) {
    alert("코스에 최소 1개 이상의 장소를 추가해 주세요.");
    return;
  }

  const titleInput = document.getElementById("course-title-input");
  const title = titleInput.value.trim() || `${draftCourse[0].title} 외 ${draftCourse.length - 1}곳 코스`;

  await addDoc(collection(db, "users", currentUser.uid, "courses"), {
    title,
    stops: draftCourse,
    stopCount: draftCourse.length,
    totalDistance: getTotalCourseDistance(),
    createdAt: new Date().toISOString(),
  });

  alert(`'${title}' 코스가 저장되었습니다!`);
  titleInput.value = "";
  loadSavedCourses();
}

async function loadSavedCourses() {
  const gridEl = document.getElementById("saved-courses-grid");
  const noticeEl = document.getElementById("course-login-notice");
  const countEl = document.getElementById("course-count");

  if (!currentUser) {
    noticeEl.classList.remove("hidden");
    gridEl.innerHTML = "";
    countEl.textContent = "0";
    return;
  }

  noticeEl.classList.add("hidden");
  const q = query(collection(db, "users", currentUser.uid, "courses"), orderBy("createdAt", "desc"));
  const snap = await getDocs(q);
  const courses = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  countEl.textContent = String(courses.length);

  gridEl.innerHTML = "";
  if (courses.length === 0) {
    gridEl.innerHTML = `<div class="empty-box" style="grid-column:1/-1;">저장된 여행 코스가 없습니다. 탐색 탭에서 동선을 만들고 저장해 보세요!</div>`;
    return;
  }

  courses.forEach((course) => {
    const card = document.createElement("div");
    card.className = "saved-course-card";
    const stopsHtml = (course.stops || [])
      .map((s, i) => `<li><strong>${i + 1}. ${s.title}</strong> ${s.memo ? `<span style="color:#059669;">(${s.memo})</span>` : ""}</li>`)
      .join("");

    card.innerHTML = `
      <div class="saved-course-title">🧳 ${course.title}</div>
      <div class="saved-course-meta">총 ${course.stopCount}개 경유지 · 예상 직선거리 ${course.totalDistance} km</div>
      <ul class="saved-stops">${stopsHtml}</ul>
      <div class="card-actions">
        <button class="btn btn-primary btn-sm" data-act="load-map">🗺️ 지도에 경로 불러오기</button>
        <button class="btn btn-danger btn-sm" data-act="delete">코스 삭제</button>
      </div>
    `;

    card.querySelector('[data-act="load-map"]').addEventListener("click", () => {
      draftCourse = JSON.parse(JSON.stringify(course.stops || []));
      document.getElementById("course-title-input").value = course.title;
      document.querySelector('[data-view="explore"]').click();
      renderDraftCourse();
      renderCourseOnMap();
    });

    card.querySelector('[data-act="delete"]').addEventListener("click", async () => {
      await deleteDoc(doc(db, "users", currentUser.uid, "courses", course.id));
      loadSavedCourses();
    });

    gridEl.appendChild(card);
  });
}

// ==================== 6. 기능 3: 나의 여행 발자국 (스탬프 지도 & 지역 정복 통계) ====================
async function saveFootprint(item) {
  if (!currentUser) {
    alert("여행 발자국을 저장하려면 먼저 로그인해 주세요.");
    openAuthModal(false);
    return;
  }

  const contentId = String(item.contentid);
  const regionName = (item.addr1 || "").split(" ")[0] || "기타";

  await setDoc(
    doc(db, "users", currentUser.uid, "footprints", contentId),
    {
      contentid: contentId,
      contenttypeid: String(item.contenttypeid || currentContentType),
      title: item.title || "",
      addr1: item.addr1 || "",
      region: regionName,
      firstimage: toHttps(item.firstimage),
      mapx: String(item.mapx || ""),
      mapy: String(item.mapy || ""),
      visited: false,
      visitedDate: "",
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );

  alert(`'${item.title}'이(가) 나의 여행 발자국(가고 싶은 곳)에 추가되었습니다!`);
  loadFootprints();
}

async function loadFootprints() {
  const noticeEl = document.getElementById("fp-login-notice");
  const workspaceEl = document.getElementById("fp-workspace");
  const countEl = document.getElementById("fp-count");

  if (!currentUser) {
    noticeEl.classList.remove("hidden");
    workspaceEl.classList.add("hidden");
    countEl.textContent = "0";
    return;
  }

  noticeEl.classList.add("hidden");
  workspaceEl.classList.remove("hidden");

  const snap = await getDocs(collection(db, "users", currentUser.uid, "footprints"));
  const items = snap.docs.map((d) => d.data());
  countEl.textContent = String(items.length);

  // 통계 집계
  const visitedItems = items.filter((i) => i.visited);
  const wishCount = items.length - visitedItems.length;
  const regions = [...new Set(visitedItems.map((i) => i.region).filter(Boolean))];

  document.getElementById("stat-total").textContent = `${items.length}곳`;
  document.getElementById("stat-visited").textContent = `${visitedItems.length}곳`;
  document.getElementById("stat-wish").textContent = `${wishCount}곳`;
  document.getElementById("stat-regions").textContent =
    regions.length > 0 ? regions.join(", ") : "방문 완료 체크를 누르면 정복 지역이 표시됩니다";

  // 스탬프 지도 핀 렌더링
  if (fpMap) {
    fpOverlays.forEach((o) => o.setMap(null));
    fpOverlays = [];
    const bounds = new kakao.maps.LatLngBounds();
    let valid = 0;

    items.forEach((fp) => {
      const lat = parseFloat(fp.mapy);
      const lng = parseFloat(fp.mapx);
      if (!lat || !lng) return;
      const pos = new kakao.maps.LatLng(lat, lng);
      bounds.extend(pos);
      valid++;

      const cls = fp.visited ? "visited" : "wish";
      const icon = fp.visited ? "🚩" : "💙";
      const overlay = new kakao.maps.CustomOverlay({
        map: fpMap,
        position: pos,
        content: `<div class="map-pin ${cls}">${icon} ${fp.title}</div>`,
        yAnchor: 1.3,
      });
      fpOverlays.push(overlay);
    });

    if (valid > 0) fpMap.setBounds(bounds);
  }

  // 카드 렌더링
  const listEl = document.getElementById("fp-list");
  listEl.innerHTML = "";
  if (items.length === 0) {
    listEl.innerHTML = `<div class="empty-box" style="grid-column:1/-1;">저장된 발자국이 없습니다. 탐색 탭에서 [👣 발자국] 버튼을 눌러 추가해 보세요!</div>`;
    return;
  }

  items.forEach((fp) => {
    const card = document.createElement("div");
    card.className = "tour-card";
    const statusBadge = fp.visited
      ? `<span class="status-pill pill-visited">🚩 다녀온 곳 (${fp.visitedDate || "완료"})</span>`
      : `<span class="status-pill pill-wish">💙 가고 싶은 곳</span>`;

    card.innerHTML = `
      ${fp.firstimage ? `<img src="${fp.firstimage}" alt="${fp.title}" />` : `<div class="no-img">제공 이미지 없음</div>`}
      <div><span class="card-tag">${fp.region}</span>${statusBadge}</div>
      <div class="card-title">${fp.title}</div>
      <div class="card-info">📍 ${fp.addr1}</div>
      <div class="card-actions">
        <button class="btn ${fp.visited ? "btn-secondary" : "btn-success"} btn-sm" data-act="toggle">
          ${fp.visited ? "가고 싶은 곳으로 변경" : "🚩 방문 완료 스탬프"}
        </button>
        <button class="btn btn-danger btn-sm" data-act="delete">삭제</button>
      </div>
    `;

    card.querySelector('[data-act="toggle"]').addEventListener("click", async () => {
      const nextVisited = !fp.visited;
      const today = nextVisited ? new Date().toISOString().slice(0, 10) : "";
      await setDoc(
        doc(db, "users", currentUser.uid, "footprints", fp.contentid),
        { visited: nextVisited, visitedDate: today, updatedAt: new Date().toISOString() },
        { merge: true }
      );
      loadFootprints();
    });

    card.querySelector('[data-act="delete"]').addEventListener("click", async () => {
      await deleteDoc(doc(db, "users", currentUser.uid, "footprints", fp.contentid));
      loadFootprints();
    });

    listEl.appendChild(card);
  });
}

// ==================== 7. Firebase 회원가입(이메일 검증 + 이름 저장) / 로그인 ====================
const authModal = document.getElementById("auth-modal");
const nameWrap = document.getElementById("name-field-wrap");
const authError = document.getElementById("auth-error");

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function openAuthModal(signup = false) {
  isSignupMode = signup;
  authError.textContent = "";
  document.getElementById("auth-modal-title").textContent = signup ? "회원가입" : "로그인";
  document.getElementById("btn-auth-submit").textContent = signup ? "가입하기" : "로그인";
  document.getElementById("auth-toggle-msg").textContent = signup ? "이미 계정이 있으신가요?" : "아직 회원이 아니신가요?";
  document.getElementById("btn-toggle-auth").textContent = signup ? "로그인" : "회원가입";
  nameWrap.classList.toggle("hidden", !signup);
  authModal.classList.remove("hidden");
}

document.getElementById("btn-open-auth").addEventListener("click", () => openAuthModal(false));
document.getElementById("btn-close-auth").addEventListener("click", () => authModal.classList.add("hidden"));
document.getElementById("btn-close-detail").addEventListener("click", () => document.getElementById("detail-modal").classList.add("hidden"));
document.getElementById("btn-toggle-auth").addEventListener("click", () => openAuthModal(!isSignupMode));

document.getElementById("auth-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  authError.textContent = "";

  const name = document.getElementById("auth-name").value.trim();
  const email = document.getElementById("auth-email").value.trim();
  const password = document.getElementById("auth-password").value;

  if (!isValidEmail(email)) {
    authError.textContent = "올바른 이메일 형식을 입력해 주세요.";
    return;
  }
  if (password.length < 6) {
    authError.textContent = "비밀번호는 6자 이상 입력해 주세요.";
    return;
  }

  try {
    if (isSignupMode) {
      if (!name) {
        authError.textContent = "화면에 표시할 이름을 입력해 주세요.";
        return;
      }
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      await updateProfile(cred.user, { displayName: name });
      await setDoc(doc(db, "users", cred.user.uid), {
        uid: cred.user.uid,
        name,
        email,
        createdAt: new Date().toISOString(),
      });
      currentUserName = name;
      document.getElementById("user-display").textContent = `👋 ${name}님`;
    } else {
      await signInWithEmailAndPassword(auth, email, password);
    }
    authModal.classList.add("hidden");
    e.target.reset();
  } catch (err) {
    authError.textContent = `인증 오류: ${err.message}`;
  }
});

document.getElementById("btn-logout").addEventListener("click", () => signOut(auth));

onAuthStateChanged(auth, async (user) => {
  currentUser = user;
  const displayEl = document.getElementById("user-display");
  const openBtn = document.getElementById("btn-open-auth");
  const logoutBtn = document.getElementById("btn-logout");

  if (user) {
    let displayName = user.displayName;
    if (!displayName) {
      const snap = await getDoc(doc(db, "users", user.uid));
      displayName = snap.exists() ? snap.data().name : user.email;
    }
    currentUserName = displayName;
    displayEl.textContent = `👋 ${displayName}님`;
    displayEl.classList.remove("hidden");
    openBtn.classList.add("hidden");
    logoutBtn.classList.remove("hidden");
  } else {
    currentUserName = "";
    displayEl.classList.add("hidden");
    openBtn.classList.remove("hidden");
    logoutBtn.classList.add("hidden");
  }
  loadSavedCourses();
  loadFootprints();
});

// ==================== 8. 이벤트 바인딩 ====================
document.querySelectorAll(".cat-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".cat-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    currentContentType = btn.dataset.type;
    fetchTourList();
  });
});

document.getElementById("btn-search").addEventListener("click", fetchTourList);
document.getElementById("filter-area").addEventListener("change", fetchTourList);
document.getElementById("btn-reset").addEventListener("click", () => {
  document.getElementById("filter-area").value = "";
  document.getElementById("search-keyword").value = "";
  fetchTourList();
});
document.getElementById("btn-exit-nearby").addEventListener("click", () => {
  document.getElementById("nearby-banner").classList.add("hidden");
  renderTourCards(lastSearchItems);
  renderSearchMarkers(lastSearchItems);
});

document.getElementById("btn-show-search-map").addEventListener("click", () => renderSearchMarkers(lastSearchItems));
document.getElementById("btn-show-course-map").addEventListener("click", renderCourseOnMap);
document.getElementById("btn-clear-course").addEventListener("click", () => {
  draftCourse = [];
  renderDraftCourse();
  renderSearchMarkers(lastSearchItems);
});
document.getElementById("btn-save-course").addEventListener("click", saveCourseToFirestore);

document.querySelectorAll(".view-tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".view-tab").forEach((t) => t.classList.remove("active"));
    document.querySelectorAll(".view-section").forEach((s) => s.classList.remove("active"));
    tab.classList.add("active");
    document.getElementById(`view-${tab.dataset.view}`).classList.add("active");

    if (tab.dataset.view === "explore" && map) map.relayout();
    if (tab.dataset.view === "footprints" && fpMap) {
      fpMap.relayout();
      loadFootprints();
    }
  });
});

fetchTourList();