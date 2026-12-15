const tour = document.getElementById('tour');
const card = document.getElementById('tour-card');
const ring = document.getElementById('spotlight');
const viewport = window.visualViewport;
const resize = new ResizeObserver(() => position(true));
const blocked = [];
let target;

function position(scrollIntoView = false) {
  if (!target) return;
  const width = document.documentElement.clientWidth;
  const height = viewport?.height ?? innerHeight;
  const top = viewport?.offsetTop ?? 0;
  const margin = 14;
  const gap = 28;
  let rect = target.getBoundingClientRect();
  const right = width - rect.right >= card.offsetWidth + gap + margin;
  const left = rect.left >= card.offsetWidth + gap + margin;
  const beside = right || left;
  const clamp = (value, max) => Math.max(margin, Math.min(value, max - margin));

  // Make room for the instructions on short screens and when a keyboard opens.
  card.style.maxHeight = `${Math.max(130, height - margin * 2 - (beside ? 0 : rect.height + gap))}px`;
  const space = card.offsetHeight + gap;
  if (scrollIntoView) {
    const above = rect.top - top >= space + margin;
    const below = rect.bottom - top <= height - space - margin;
    let y = rect.top - top;
    if (beside || above || below) {
      y = clamp(y, height - rect.height);
    } else {
      y = rect.top + scrollY >= space + margin ? space + margin : height - space - margin - rect.height;
    }
    window.scrollBy(0, rect.top - top - y);
    rect = target.getBoundingClientRect();
  }

  const pad = 8;
  Object.assign(ring.style, {
    left: `${rect.left - pad}px`, top: `${rect.top - pad}px`,
    width: `${rect.width + pad * 2}px`, height: `${rect.height + pad * 2}px`,
  });
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const below = rect.bottom + space <= top + height - margin + 1 || cy < top + height / 2;
  const x = beside ? (right ? rect.right + gap : rect.left - gap - card.offsetWidth) : cx - card.offsetWidth / 2;
  const y = beside ? cy - card.offsetHeight / 2 : (below ? rect.bottom + gap : rect.top - space);
  card.dataset.side = beside ? (right ? 'right' : 'left') : (below ? 'below' : 'above');
  card.style.left = `${clamp(x, width - card.offsetWidth)}px`;
  card.style.top = `${top + clamp(y - top, height - card.offsetHeight)}px`;
  card.style.setProperty('--pointer', `${beside ? cy - card.offsetTop : cx - card.offsetLeft}px`);
}

function releaseTarget() {
  resize.disconnect();
  for (const element of blocked) element.inert = false;
  blocked.length = 0;
}

export function highlight(element, interactive) {
  releaseTarget();
  target = element;
  // Keep the real controls in their form, with only the current task reachable.
  let branch = target;
  if (!interactive) {
    for (const control of target.querySelectorAll('button, input, select')) {
      control.inert = true;
      blocked.push(control);
    }
  }
  while (branch !== document.body) {
    for (const sibling of branch.parentElement.children) {
      if (sibling !== branch && sibling !== tour && !sibling.inert) {
        sibling.inert = true;
        blocked.push(sibling);
      }
    }
    branch = branch.parentElement;
  }
  const previous = tour.hidden ? null : ring.getBoundingClientRect();
  tour.hidden = false;
  card.querySelector('.tour-body').scrollTop = 0;
  position(true);
  if (previous && matchMedia('(prefers-reduced-motion: no-preference)').matches) {
    const { left, top, width, height } = previous;
    ring.animate([{ left: left + 'px', top: top + 'px', width: width + 'px', height: height + 'px' }, {}],
      { duration: 290, easing: 'ease-out' });
  }
  resize.observe(card);
  resize.observe(target);
  document.getElementById('tour-title').focus({ preventScroll: true });
}

export function clearHighlight() {
  releaseTarget();
  tour.hidden = true;
  target = null;
}

document.addEventListener('keydown', event => {
  if (!target || event.key !== 'Tab') return;
  // Keep the highlighted controls first in the tab order, even though the card follows the form.
  const controls = [...document.querySelectorAll('button:enabled, input:enabled')]
    .filter(control => !control.closest('[inert], [hidden]'));
  const index = controls.indexOf(document.activeElement);
  const next = event.shiftKey ? (index <= 0 ? controls.length - 1 : index - 1) : (index + 1) % controls.length;
  event.preventDefault();
  controls[next].focus();
});

window.addEventListener('scroll', () => position(), true);
window.addEventListener('resize', () => position(true));
viewport?.addEventListener('resize', () => position(true));
viewport?.addEventListener('scroll', () => position());
