// Generated from design/Yuka.dc.html by scripts/build-avatar.mjs — do not edit by hand.
class DCLogic { constructor(props) { this.props = props; } }
class Component extends DCLogic {
  renderVals() {
    const s = this.props.state ?? 'idle';
    const size = Number(this.props.size ?? 120);
    const on = (b) => (b ? 'inline' : 'none');
    const look = s === 'thinking' ? { dx: 4, dy: -4 } : s === 'listening' ? { dx: -4, dy: 0 } : { dx: 0, dy: 0 };
    const mouths = {
      idle: 'M52 84 Q60 89 68 84', listening: 'M54 85 Q60 87 66 85', thinking: 'M54 86 L64 84',
      working: 'M50 85 L54 85 M58 85 L62 85 M66 85 L70 85', happy: 'M48 82 Q60 94 72 82', calling_human: 'M50 83 Q60 91 70 83', calm: 'M53 86 L67 86'
    };
    const labels = {
      idle: 'Юка ждёт сообщения', listening: 'Юка слушает', thinking: 'Юка думает', working: 'Юка работает с ЮKassa',
      happy: 'Юка рада: оплата прошла', calling_human: 'Юка зовёт человека', calm: 'Юка спокойна'
    };
    const active = s === 'working' || s === 'thinking' || s === 'listening';
    return {
      w: size, h: Math.round(size * 142 / 132), label: labels[s] || labels.idle,
      bodyClass: s === 'happy' ? 'yk-hop' : s === 'calm' ? '' : 'yk-body',
      antClass: active ? 'yk-glow' : '',
      antFill: s === 'happy' ? '#B6F23A' : active ? '#22D3EE' : s === 'calm' ? '#0A2540' : '#22D3EE',
      antGlow: s === 'happy' ? 'drop-shadow(0 0 6px #B6F23A)' : s === 'calm' ? 'none' : 'drop-shadow(0 0 5px #22D3EE)',
      orbitOpacity: s === 'calm' ? 0 : active ? 1 : 0.55,
      orbitClass: s === 'calm' ? '' : 'yk-orbit',
      scanOpacity: active ? 0.22 : 0.08,
      eyeColor: s === 'thinking' ? '#7DB8FF' : '#22D3EE',
      mouthColor: s === 'happy' ? '#B6F23A' : s === 'calm' ? '#7DB8FF' : '#22D3EE',
      dRings: on(s === 'listening'), dHalo: on(s === 'working'), dWave: on(s === 'calling_human'), dSignal: on(s === 'working'),
      dDots: on(s !== 'happy' && s !== 'calm'), dArcs: on(s === 'happy'), dCalm: on(s === 'calm'),
      dDots3: on(s === 'thinking'), dCard: on(s === 'working'), dSpark: on(s === 'happy'),
      eyeLx: 41 + look.dx, eyeRx: 69 + look.dx, eyeY: 61 + look.dy,
      mouth: mouths[s] || mouths.idle
    };
  }
}

const TEMPLATE = "<svg viewBox=\"-6 -6 132 142\" width=\"{{w}}\" height=\"{{h}}\" role=\"img\" aria-label=\"{{label}}\" style=\"display: block; overflow: visible;\">\n  <defs>\n    <clipPath id=\"yk-visor\"><rect x=\"24\" y=\"44\" width=\"72\" height=\"52\" rx=\"24\"></rect></clipPath>\n  </defs>\n\n  <g style=\"display: {{dRings}};\">\n    <circle class=\"yk-ring\" cx=\"60\" cy=\"72\" r=\"56\" fill=\"none\" stroke=\"#22D3EE\" stroke-width=\"2\"></circle>\n    <circle class=\"yk-ring\" cx=\"60\" cy=\"72\" r=\"56\" fill=\"none\" stroke=\"#22D3EE\" stroke-width=\"2\" style=\"animation-delay: .7s;\"></circle>\n  </g>\n  <g style=\"display: {{dHalo}};\">\n    <circle class=\"yk-glow\" cx=\"60\" cy=\"74\" r=\"60\" fill=\"#22D3EE\" opacity=\".14\"></circle>\n  </g>\n\n  <g transform=\"rotate(-14 60 78)\" style=\"opacity: {{orbitOpacity}};\">\n    <ellipse cx=\"60\" cy=\"78\" rx=\"62\" ry=\"15\" fill=\"none\" stroke=\"#22D3EE\" stroke-width=\"1.2\" opacity=\".45\"></ellipse>\n    <ellipse class=\"{{orbitClass}}\" cx=\"60\" cy=\"78\" rx=\"62\" ry=\"15\" fill=\"none\" stroke=\"#22D3EE\" stroke-width=\"2.2\" stroke-linecap=\"round\" stroke-dasharray=\"18 222\"></ellipse>\n    <circle cx=\"-2\" cy=\"78\" r=\"3\" fill=\"#22D3EE\"></circle>\n    <circle cx=\"122\" cy=\"78\" r=\"3\" fill=\"#B6F23A\"></circle>\n  </g>\n\n  <g class=\"{{bodyClass}}\">\n    <path d=\"M60 22 L60 11\" stroke=\"#0A2540\" stroke-width=\"3\" stroke-linecap=\"round\"></path>\n    <g style=\"display: {{dSignal}};\" fill=\"none\" stroke=\"#22D3EE\" stroke-width=\"2\" stroke-linecap=\"round\">\n      <path class=\"yk-glow\" d=\"M50 2 A14 14 0 0 1 70 2\"></path>\n      <path class=\"yk-glow\" d=\"M45 -4 A21 21 0 0 1 75 -4\" style=\"animation-delay: .3s;\"></path>\n    </g>\n    <circle class=\"{{antClass}}\" cx=\"60\" cy=\"8\" r=\"6\" fill=\"{{antFill}}\" style=\"filter: {{antGlow}};\"></circle>\n\n    <path d=\"M60 18 C 92 18 108 44 108 74 C 108 104 88 122 60 122 C 32 122 12 104 12 74 C 12 44 28 18 60 18 Z\" fill=\"#0070F0\"></path>\n    <path d=\"M30 34 C 38 25 48 21 60 21\" fill=\"none\" stroke=\"#FFFFFF\" stroke-width=\"3\" stroke-linecap=\"round\" opacity=\".35\"></path>\n    <path d=\"M60 18 C 92 18 108 44 108 74 C 108 104 88 122 60 122\" fill=\"none\" stroke=\"#22D3EE\" stroke-width=\"1.5\" opacity=\".55\"></path>\n\n    <g fill=\"none\" stroke=\"#FFFFFF\" stroke-width=\"1.4\" stroke-linecap=\"round\" opacity=\".32\">\n      <path d=\"M40 100 L40 110 L50 110\"></path><path d=\"M80 100 L80 108 L70 108 L70 114\"></path><path d=\"M60 98 L60 116\"></path>\n    </g>\n    <g fill=\"#FFFFFF\" opacity=\".55\"><circle cx=\"50\" cy=\"110\" r=\"2\"></circle><circle cx=\"70\" cy=\"114\" r=\"2\"></circle><circle cx=\"60\" cy=\"116\" r=\"2\"></circle></g>\n\n    <g style=\"display: {{dWave}};\"><path class=\"yk-wave\" d=\"M100 84 C 112 78 116 66 112 58\" fill=\"none\" stroke=\"#0070F0\" stroke-width=\"9\" stroke-linecap=\"round\"></path></g>\n\n    <rect x=\"24\" y=\"44\" width=\"72\" height=\"52\" rx=\"24\" fill=\"#0A2540\"></rect>\n    <g clip-path=\"url(#yk-visor)\">\n      <g opacity=\".14\" stroke=\"#22D3EE\" stroke-width=\"1\"><path d=\"M24 54 H96 M24 62 H96 M24 70 H96 M24 78 H96 M24 86 H96\"></path></g>\n      <rect class=\"yk-scan\" x=\"24\" y=\"40\" width=\"72\" height=\"8\" fill=\"#22D3EE\" opacity=\"{{scanOpacity}}\"></rect>\n    </g>\n    <rect x=\"24\" y=\"44\" width=\"72\" height=\"52\" rx=\"24\" fill=\"none\" stroke=\"#22D3EE\" stroke-width=\"1.2\" opacity=\".5\"></rect>\n\n    <g class=\"yk-eyes\" style=\"display: {{dDots}}; filter: drop-shadow(0 0 4px {{eyeColor}});\">\n      <rect x=\"{{eyeLx}}\" y=\"{{eyeY}}\" width=\"10\" height=\"13\" rx=\"5\" fill=\"{{eyeColor}}\"></rect>\n      <rect x=\"{{eyeRx}}\" y=\"{{eyeY}}\" width=\"10\" height=\"13\" rx=\"5\" fill=\"{{eyeColor}}\"></rect>\n    </g>\n    <g style=\"display: {{dArcs}}; filter: drop-shadow(0 0 4px #B6F23A);\" fill=\"none\" stroke=\"#B6F23A\" stroke-width=\"4\" stroke-linecap=\"round\">\n      <path d=\"M39 72 Q46 62 53 72\"></path><path d=\"M67 72 Q74 62 81 72\"></path>\n    </g>\n    <g style=\"display: {{dCalm}};\" fill=\"none\" stroke=\"#7DB8FF\" stroke-width=\"4\" stroke-linecap=\"round\">\n      <path d=\"M40 70 L52 70\"></path><path d=\"M68 70 L80 70\"></path>\n    </g>\n    <path d=\"{{mouth}}\" fill=\"none\" stroke=\"{{mouthColor}}\" stroke-width=\"3\" stroke-linecap=\"round\" style=\"filter: drop-shadow(0 0 3px {{mouthColor}});\"></path>\n  </g>\n\n  <g style=\"display: {{dDots3}};\" fill=\"#22D3EE\">\n    <circle class=\"yk-glow\" cx=\"92\" cy=\"12\" r=\"3.5\"></circle><circle class=\"yk-glow\" cx=\"102\" cy=\"5\" r=\"3.5\" style=\"animation-delay: .2s;\"></circle><circle class=\"yk-glow\" cx=\"112\" cy=\"0\" r=\"3.5\" style=\"animation-delay: .4s;\"></circle>\n  </g>\n  <g style=\"display: {{dCard}};\">\n    <rect x=\"88\" y=\"98\" width=\"30\" height=\"21\" rx=\"4\" fill=\"#0A2540\" stroke=\"#22D3EE\" stroke-width=\"1\"></rect><rect x=\"88\" y=\"103\" width=\"30\" height=\"4\" fill=\"#22D3EE\"></rect>\n  </g>\n  <g style=\"display: {{dSpark}};\" fill=\"#B6F23A\">\n    <circle cx=\"60\" cy=\"72\" r=\"64\" fill=\"none\" stroke=\"#B6F23A\" stroke-width=\"2.5\" opacity=\".9\"></circle>\n    <path d=\"M10 22 l3 7 7 3 -7 3 -3 7 -3 -7 -7 -3 7 -3z\"></path><path d=\"M108 30 l2 5 5 2 -5 2 -2 5 -2 -5 -5 -2 5 -2z\"></path>\n  </g>\n</svg>";
let uid = 0;
export function yukaSVG(state = "idle", size = 40) {
  const v = new Component({ state, size }).renderVals();
  uid += 1;
  return TEMPLATE.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, k) => String(v[k] ?? "")).replace(/yk-visor/g, "yk-visor" + uid);
}
