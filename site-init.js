// 브라우저 단계에서 타 사이트의 화면 삽입을 제한합니다.
if (window.self === window.top) {
  document.documentElement.removeAttribute("data-top-only");
}

// 이전 버전의 전화번호 기반 신청 기록만 삭제합니다.
try { localStorage.removeItem("dreamSubmitCounts"); } catch (_) {}

window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());
gtag('config', 'AW-18126831450');


window.__dreamTurnstileToken = "";

function onTurnstileSuccess(token){
  window.__dreamTurnstileToken = String(token || "");
}

function onTurnstileExpired(){
  window.__dreamTurnstileToken = "";
}

function onTurnstileError(){
  window.__dreamTurnstileToken = "";
}
