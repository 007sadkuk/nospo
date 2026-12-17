// E안 움직임: 화면 모양만 바꿈 (데이터·기능 코드는 건드리지 않음)
(() => {
  const body = document.body;
  // 1) 탭 바꿀 때 배경 사진을 겹쳐서 바꾸고, 큰 제목을 아래에서 올림
  const fx = document.createElement('div'); fx.className = 'bandfx'; fx.setAttribute('aria-hidden', 'true');
  body.prepend(fx);
  let cur = '';
  const swap = (animate) => {
    const img = getComputedStyle(body).getPropertyValue('--img').trim();
    if (!img || img === cur) return;
    cur = img;
    const layer = document.createElement('i'); layer.style.backgroundImage = img;
    fx.appendChild(layer);
    requestAnimationFrame(() => requestAnimationFrame(() => layer.classList.add('on')));
    [...fx.children].slice(0, -1).forEach(old => setTimeout(() => old.remove(), 700));
    if (animate) { body.classList.remove('swap'); void body.offsetWidth; body.classList.add('swap'); }
  };
  const tabs = document.querySelector('.tabs');
  new MutationObserver(() => swap(true)).observe(tabs, { subtree: true, attributes: true, attributeFilter: ['aria-selected'] });
  swap(false);
  // 2) 사진 띠를 지나 내리면 헤더를 흰 바로 바꿔 위에 붙임
  const limit = () => parseFloat(getComputedStyle(body).getPropertyValue('--bandh')) - 160;
  let on = null;
  const onScroll = () => { const v = scrollY > limit(); if (v !== on) { on = v; body.classList.toggle('scrolled', v); } };
  addEventListener('scroll', onScroll, { passive: true }); onScroll();
})();
