// Appends a floating "scroll to top" button to <body> (fixed positioning, independent of
// any view container), visible only once the page has scrolled past a threshold. Returns
// a dispose function — call it from the owning view's own dispose so the button/listener
// don't leak across navigations.
export function attachScrollToTop({ threshold = 400 } = {}) {
  const btn = document.createElement('button');
  btn.className = 'scroll-to-top-btn';
  btn.title = 'Scroll to top';
  btn.innerHTML = '&#8593;';
  document.body.appendChild(btn);

  function onScroll() {
    btn.classList.toggle('visible', window.scrollY > threshold);
  }
  function onClick() {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  onScroll();
  window.addEventListener('scroll', onScroll);
  btn.addEventListener('click', onClick);

  return () => {
    window.removeEventListener('scroll', onScroll);
    btn.remove();
  };
}
