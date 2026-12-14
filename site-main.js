
// 브라우저 단위의 보조 제한입니다. 최종 중복 처리는 서버에서 수행합니다.
// 원래 일자 기준(UTC)을 유지하고 날짜가 바뀐 후 처음 열 때 키와 횟수를 교체합니다.
// 전화번호 원문 대신 브라우저별로 생성한 추출 불가 키의 HMAC만 저장합니다.
const submissionLimit = (() => {
  const today = () => new Date().toISOString().slice(0, 10);
  const dbName = "daily-form-limit-v1";
  let memory;
  function update(day, key, token) {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(dbName, 1);
      req.onupgradeneeded = () => req.result.createObjectStore("limit");
      req.onerror = req.onblocked = () => reject(new Error("storage unavailable"));
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction("limit", "readwrite");
        const store = tx.objectStore("limit");
        const get = store.get("daily");
        let record;
        tx.onabort = () => reject(new Error("storage unavailable"));
        tx.oncomplete = () => resolve(record);
        get.onsuccess = () => {
          record = get.result;
          if (!record || record.day !== day) {
            if (today() !== day || token) return;
            record = {day, key, counts: {}, last: 0};
            store.put(record, "daily");
          }
          if (token && record.day === day) {
            record.counts[token] = (record.counts[token] || 0) + 1;
            record.last = Date.now();
            store.put(record, "daily");
          }
        };
        db.close();
      };
    });
  }
  function bounded(promise) {
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("storage timeout")), 1200);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
  }
  async function state(day) {
    if (!memory || memory.day !== day) {
      const key = await crypto.subtle.generateKey({name:"HMAC", hash:"SHA-256"}, false, ["sign"]);
      memory = {day, key, counts:{}, last:0};
    }
    try {
      const saved = await bounded(update(day, memory.key));
      if (saved && saved.day === day) memory = saved;
    } catch (_) { /* 저장이 차단된 경우 이 페이지의 메모리만 사용 */ }
    return memory;
  }
  const ready = state(today()).catch(() => null);
  return async phone => {
    try {
      await ready;
      const day = today();
      const current = await state(day);
      const digest = await crypto.subtle.sign("HMAC", current.key, new TextEncoder().encode(phone));
      const token = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2,"0")).join("");
      return {
        count: current.counts[token] || 0,
        last: current.last,
        record: async () => {
          current.counts[token] = (current.counts[token] || 0) + 1;
          current.last = Date.now();
          try { await bounded(update(day, current.key, token)); } catch (_) {}
        }
      };
    } catch (_) {
      // 보조 제한을 사용할 수 없어도 서버 검증과 신청 처리는 유지합니다.
      return {count:0, last:0, record:async () => {}};
    }
  };
})();


// 슬라이드
let current = 0;
const slides = document.getElementById("slides");
const dots = document.querySelectorAll(".dot");

setInterval(function(){
  current = (current + 1) % 3;
  slides.style.transform = "translateX(-" + (current * 100) + "%)";
  dots.forEach(function(d){ d.classList.remove("active"); });
  dots[current].classList.add("active");
}, 3000);

// 최근 상담 접수 현황
const names = [
  "김**","이**","박**","최**","정**","강**","조**","윤**","장**","임**",
  "한**","오**","서**","신**","권**","황**","안**","송**","류**","전**",
  "홍**","고**","문**","양**","손**","배**","백**","허**","유**","남**",
  "심**","노**","하**","곽**","성**","차**","주**","우**","구**","민**",
  "진**","엄**","채**","원**","천**","방**","공**","현**","함**","변**"
];

const amounts = [
  "100만원","200만원","300만원","500만원","700만원",
  "1000만원","1500만원","2000만원","3000만원","5000만원"
];

const status = [
  {text:"상담중", class:"wait"},
  {text:"신청완료", class:"ok"},
  {text:"상담완료", class:"done"}
];

function addItem(){
  const name = names[Math.floor(Math.random() * names.length)];
  const amount = amounts[Math.floor(Math.random() * amounts.length)];
  const stat = status[Math.floor(Math.random() * status.length)];

  const div = document.createElement("div");
  div.className = "live-item";
  div.innerHTML = `
    <div class="live-left">
      <div class="live-name">${name} 고객님</div>
      <div class="live-amount">${amount}</div>
    </div>
    <div>
      <span class="badge ${stat.class}">${stat.text}</span>
    </div>
  `;

  const list = document.getElementById("list");
  list.prepend(div);

  if(list.children.length > 5){
    list.removeChild(list.lastChild);
  }
}

for(let i = 0; i < 3; i++) addItem();
setInterval(addItem, 10000);

const WORKER_URL = "https://dream-secure-gateway.choemiseon696.workers.dev";
// 상담 신청 한 건에만 붙일 유입경로입니다. 별도의 서버 요청이나 저장은 하지 않습니다.
// 개인정보가 포함될 수 있는 전체 이전 URL 대신 외부 도메인만 사용합니다.
function getLeadTrafficSource() {
  const params = new URLSearchParams(window.location.search);
  const safeTag = function(value) {
    return String(value || "").replace(/[^a-zA-Z0-9가-힣_.-]/g, "").slice(0, 32);
  };
  const utmSource = safeTag(params.get("utm_source"));
  const utmMedium = safeTag(params.get("utm_medium"));
  if (utmSource) {
    return "UTM:" + utmSource + (utmMedium ? "/" + utmMedium : "");
  }
  try {
    const referer = new URL(document.referrer);
    const host = referer.hostname.toLowerCase();
    if (host && host !== window.location.hostname.toLowerCase()) {
      return host.slice(0, 120);
    }
  } catch (_ignored) {}
  return "출처 확인 불가";
}
const LEAD_TRAFFIC_SOURCE = getLeadTrafficSource();


const ALLOWED_GENDERS = ["남", "여"];
const ALLOWED_TIMES = [
  "09:00 ~ 10:00",
  "10:00 ~ 11:00",
  "11:00 ~ 12:00",
  "12:00 ~ 13:00",
  "13:00 ~ 14:00",
  "14:00 ~ 15:00",
  "15:00 ~ 16:00",
  "16:00 ~ 17:00",
  "17:00 ~ 18:00"
];
const ALLOWED_DELAY = ["유", "무"];
const ALLOWED_AMOUNTS = [
  "500만원 이하",
  "500 ~ 1000만원",
  "1000 ~ 3000만원",
  "3000만원 이상"
];

const BLOCKED_TEST_NAMES = [
  "test", "테스트", "tester", "admin", "nosecret",
  "wrongsecret", "emptysecret", "checktest", "null", "undefined"
];

const BLOCKED_TEST_PHONES = [
  "01000000000",
  "01000010001",
  "01000010002",
  "01000010003",
  "01000010009",
  "01011111111",
  "01012345678",
  "01098765432",
  "01099999999",
  "01012121212",
  "01010101010"
];

const PAGE_LOADED_AT = Date.now();
let isSubmitting = false;

function cleanText(value){
  return String(value || "")
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "")
    .replace(/<[^>]*>/g, "")
    .replace(/[<>]/g, "")
    .replace(/javascript:/gi, "")
    .replace(/onerror/gi, "")
    .replace(/onload/gi, "")
    .replace(/src=/gi, "")
    .trim();
}

function normalizePhone(value){
  return String(value || "").replace(/[^0-9]/g, "");
}

// 숫자 6자리뿐 아니라 실제 달력에 존재하는 월/일인지 확인합니다.
// 두 자리 연도는 월/일 및 윤년 검사에만 사용하며, 연령 제한은 추가하지 않습니다.
function isValidBirth(value){
  if(!/^[0-9]{6}$/.test(value)){
    return false;
  }

  const year = 2000 + Number(value.slice(0, 2));
  const month = Number(value.slice(2, 4));
  const day = Number(value.slice(4, 6));
  const date = new Date(Date.UTC(year, month - 1, day));

  return date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day;
}

function showBirthError(){
  const input = document.getElementById("birth");
  input.setAttribute("aria-invalid", "true");
  alert("생년월일을 정확히 작성해 주세요.\n예: 710101 (숫자 6자리)");
  input.focus();
  input.select();
}



function isObviouslyFakePhone(phone){
  const last8 = String(phone || "").slice(3);

  if(BLOCKED_TEST_PHONES.includes(phone)){
    return true;
  }

  if(/^(\d)\1{7}$/.test(last8)){
    return true;
  }

  if(/^(\d{2})\1{3}$/.test(last8)){
    return true;
  }

  const obviousSequences = [
    "12345678", "23456789", "98765432", "87654321",
    "01234567", "76543210"
  ];

  return obviousSequences.includes(last8);
}

async function sendTelegram(){
  const gender = cleanText(document.getElementById("gender").value);
  const name = cleanText(document.getElementById("name").value);
  const birth = cleanText(document.getElementById("birth").value);
  const phone = cleanText(document.getElementById("phone").value);
  const time = cleanText(document.getElementById("time").value);
  const loanDelay = cleanText(document.getElementById("loanDelay").value);
  const telDelay = cleanText(document.getElementById("telDelay").value);
  const amount = cleanText(document.getElementById("amount").value);
  const agree = document.getElementById("agree").checked;
  const websiteField = cleanText(document.getElementById("websiteField").value);
  const submitBtn = document.getElementById("submitBtn");

  const cleanPhone = normalizePhone(phone);

  if(!agree){
    alert("개인정보 수집 및 이용에 동의해주세요.");
    return;
  }

  if(!ALLOWED_GENDERS.includes(gender)){
    alert("성별을 선택해주세요.");
    return;
  }

  if(!/^[가-힣a-zA-Z\s]{2,15}$/.test(name)){
    alert("이름을 정확히 입력해주세요.");
    return;
  }

  if(BLOCKED_TEST_NAMES.includes(name.toLowerCase())){
    alert("정상적인 이름을 입력해주세요.");
    return;
  }

  if(!isValidBirth(birth)){
    showBirthError();
    return;
  }
  document.getElementById("birth").removeAttribute("aria-invalid");

  if(!/^010[0-9]{8}$/.test(cleanPhone)){
    alert("전화번호를 010-0000-0000 형식으로 입력해주세요.");
    return;
  }

  if(isObviouslyFakePhone(cleanPhone)){
    alert("정상적인 전화번호를 입력해주세요.");
    return;
  }

  if(!ALLOWED_TIMES.includes(time)){
    alert("연락 가능 시간을 선택해주세요.");
    return;
  }

  if(!ALLOWED_DELAY.includes(loanDelay)){
    alert("금융권 연체 여부를 선택해주세요.");
    return;
  }

  if(!ALLOWED_DELAY.includes(telDelay)){
    alert("통신 연체 여부를 선택해주세요.");
    return;
  }

  if(!ALLOWED_AMOUNTS.includes(amount)){
    alert("필요금액을 다시 선택해주세요.");
    return;
  }

  // 정상 사용자는 채워질 수 없는 필드입니다.
  if(websiteField){
    alert("접수 요청을 확인할 수 없습니다.");
    return;
  }

  // Turnstile 통과 토큰이 없으면 서버로 보내지도 않습니다.
  if(!window.__dreamTurnstileToken){
    alert("보안 확인이 완료되지 않았습니다. 잠시 후 다시 눌러주세요.");
    return;
  }

  if(isSubmitting){
    alert("이미 접수 처리 중입니다. 잠시만 기다려주세요.");
    return;
  }

  if(
    !WORKER_URL ||
    WORKER_URL.indexOf("YOUR_CLOUDFLARE_WORKER_URL") !== -1
  ){
    alert("보안 전송 주소 설정이 완료되지 않았습니다.");
    return;
  }

  isSubmitting = true;
  submitBtn.disabled = true;
  submitBtn.innerText = "접수 중...";

  const formData = new URLSearchParams();
  formData.append("turnstileToken", window.__dreamTurnstileToken);
  formData.append("gender", gender);
  formData.append("name", name);
  formData.append("birth", birth);
  formData.append("phone", cleanPhone);
  formData.append("time", time);
  formData.append("loanDelay", loanDelay);
  formData.append("telDelay", telDelay);
  formData.append("amount", amount);
  formData.append("consult", "상품 안내 상담");
  formData.append("loadedMs", String(Date.now() - PAGE_LOADED_AT));
  formData.append("hp", websiteField);
       formData.append("trafficSource", LEAD_TRAFFIC_SOURCE);

  try{
    const limit = await submissionLimit(cleanPhone);
    if (limit.count >= 2) {
      alert("이미 2회 접수된 번호입니다. 상담 연락을 기다려주세요.");
      return;
    }
    const response = await fetch(WORKER_URL, {
      credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8"
      },
      body: formData.toString()
    });

    const responseText = await response.text();
    let result = null;

    try{
      result = JSON.parse(responseText);
    }catch(parseError){
      result = null;
    }

    // JSON 또는 일반 텍스트로 반환된 생년월일 오류를 같은 팝업으로 안내합니다.
    if(/\bblocked_birth\b/i.test(responseText)){
      showBirthError();
      return;
    }

    if(!response.ok || !result || result.ok !== true){
      throw new Error("submit_rejected");
    }

    await limit.record();

    try { if(typeof gtag === "function"){
      gtag("event", "conversion", {
        "send_to": "AW-18126831450/vxoPCLPmiLQcENr-xcND",
        "value": 1.0,
        "currency": "KRW"
      });
    } } catch (_) { /* 전환 기록 실패는 접수 결과에 영향을 주지 않습니다. */ }

    alert("접수완료. 상담사 배정 후 연락드리겠습니다.");

    document.getElementById("gender").value = "";
    document.getElementById("name").value = "";
    document.getElementById("birth").value = "";
    document.getElementById("phone").value = "";
    document.getElementById("time").value = "";
    document.getElementById("loanDelay").value = "";
    document.getElementById("telDelay").value = "";
    document.getElementById("amount").selectedIndex = 0;
    document.getElementById("agree").checked = true;
    document.getElementById("websiteField").value = "";

  }catch(error){
    console.log("submit error");
    alert("접수 확인에 실패했습니다. 잠시 후 다시 시도해주세요.");

  }finally{
    isSubmitting = false;
    submitBtn.disabled = false;
    submitBtn.innerText = "상담 신청하기";

    window.__dreamTurnstileToken = "";

    if(typeof turnstile !== "undefined"){
      try{
        turnstile.reset();
      }catch(resetError){}
    }
  }
}

// 숫자만 입력합니다. 8자리 등을 임의로 잘라 다른 날짜로 만들지 않고 제출 시 안내합니다.
const birthInput = document.getElementById("birth");
birthInput.addEventListener("input", function(){
  this.value = this.value.replace(/[^0-9]/g, "");
  this.removeAttribute("aria-invalid");
});

// 전화번호 자동 하이픈 + 11자리 제한
const phoneInput = document.getElementById("phone");
phoneInput.addEventListener("input", function(){
  let value = this.value.replace(/[^0-9]/g, "").slice(0, 11);

  if(value.length < 4){
    this.value = value;
  }else if(value.length < 8){
    this.value = value.replace(/(\d{3})(\d+)/, "$1-$2");
  }else{
    this.value = value.replace(/(\d{3})(\d{4})(\d{0,4})/, "$1-$2-$3");
  }

  this.value = this.value.slice(0, 13);
});

function openPolicy(type){
  const modal = document.getElementById("policyModal");
  const title = document.getElementById("policyTitle");
  const content = document.getElementById("policyContent");

  if(type === "privacy"){
    title.innerText = "개인정보처리방침";
    content.innerHTML = `
      <p>드림인터내셔널대부중개는 상담 신청 및 금융상품 안내를 위해 아래와 같은 개인정보를 수집·이용합니다.</p>

      <strong>1. 수집 항목</strong><br>
      이름, 연락처, 생년월일, 성별, 연락 가능 시간, 금융권 연체 여부, 통신 연체 여부, 필요금액, 접속 IP 주소(신청 시 자동 수집)<br><br>

      <strong>2. 이용 목적</strong><br>
      상담 신청 확인, 금융상품 상담 안내, 고객 문의 응대, 제휴 금융사 상품 안내<br>
      접속 IP 주소는 부정 신청 확인과 자동화된 신청 방지에 사용합니다.<br><br>

      <strong>3. 보유 및 이용 기간</strong><br>
      상담 목적 달성 후 관련 법령에 따라 필요한 기간 동안 보관 후 파기합니다.<br><br>

      <strong>4. 개인정보 제3자 제공</strong><br>
      고객 상담 및 상품 안내를 위해 제휴 금융사 또는 상담 담당자에게 필요한 범위 내에서 제공될 수 있습니다.<br><br>

      <strong>5. 동의 거부 권리</strong><br>
      개인정보 수집 및 이용에 대한 동의를 거부할 수 있으나, 이 경우 상담 신청이 제한될 수 있습니다.
    `;
  }

  if(type === "terms"){
    title.innerText = "이용약관";
    content.innerHTML = `
      <p>본 약관은 드림인터내셔널대부중개가 제공하는 금융상품 상담 안내 서비스 이용에 관한 사항을 규정합니다.</p>

      <strong>1. 서비스 내용</strong><br>
      본 서비스는 고객이 입력한 정보를 바탕으로 금융상품 상담 및 제휴 금융사의 상품 안내를 제공하는 중개 서비스입니다.<br><br>

      <strong>2. 대출 실행 및 승인</strong><br>
      본 서비스는 대출 실행 또는 승인 여부를 보장하지 않으며, 실제 가능 여부는 상담 및 심사 결과에 따라 달라질 수 있습니다.<br><br>

      <strong>3. 수수료 안내</strong><br>
      중개수수료를 요구하거나 받는 행위는 불법이며, 고객에게 별도의 중개수수료를 요구하지 않습니다.<br><br>

      <strong>4. 이용자 책임</strong><br>
      이용자는 정확한 정보를 입력해야 하며, 허위 정보 입력으로 인한 불이익은 이용자에게 있을 수 있습니다.<br><br>

      <strong>5. 기타</strong><br>
      본 약관에 명시되지 않은 사항은 관련 법령 및 일반 상관례에 따릅니다.
    `;
  }

  modal.style.display = "block";
  document.body.style.overflow = "hidden";
}

function closePolicy(){
  document.getElementById("policyModal").style.display = "none";
  document.body.style.overflow = "";
}

document.getElementById("policyModal").addEventListener("click", function(e){
  if(e.target === this){
    closePolicy();
  }
});

document.querySelector('[data-action="submit"]').addEventListener("click", event => {
  sendTelegram();
});
document.querySelector('[data-action="privacy"]').addEventListener("click", event => {
  event.preventDefault();
  openPolicy('privacy');
});
document.querySelector('[data-action="terms"]').addEventListener("click", event => {
  event.preventDefault();
  openPolicy('terms');
});
document.querySelector('[data-action="close-privacy"]').addEventListener("click", event => {
  closePolicy();
});
document.querySelector('[data-action="scroll"]').addEventListener("click", event => {
  document.getElementById('formArea').scrollIntoView({behavior:'smooth'});
});
