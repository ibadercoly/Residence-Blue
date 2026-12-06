/**
 * Palette Résidence Blue — source unique des couleurs.
 * - light : valeurs EXACTES de la configuration Tailwind des maquettes
 *           (design/maquettes/tableau_de_bord/code.html).
 * Thème unique clair (aucun mode sombre).
 */
const light = {
  'on-tertiary': '#ffffff',
  'background': '#f3fafe',
  'surface-container-lowest': '#ffffff',
  'on-tertiary-container': '#fdfcff',
  'surface-variant': '#dce4e7',
  'primary-container': '#00818c',
  'inverse-surface': '#2a3135',
  'tertiary-fixed-dim': '#b0c8eb',
  'surface-container': '#e8eff3',
  'on-tertiary-fixed-variant': '#314865',
  'surface-bright': '#f3fafe',
  'surface-dim': '#d4dbdf',
  'surface-container-low': '#eef5f9',
  'secondary-fixed': '#ffdead',
  'on-error': '#ffffff',
  'secondary-fixed-dim': '#fabc4f',
  'on-secondary-fixed-variant': '#604100',
  'primary-fixed-dim': '#6fd5e2',
  'tertiary-fixed': '#d2e4ff',
  'tertiary': '#465d7b',
  'primary-fixed': '#8cf2ff',
  'on-primary-fixed': '#001f23',
  'on-primary-container': '#f6feff',
  'primary': '#00666f',
  'on-surface': '#161d20',
  'on-tertiary-fixed': '#001c37',
  'on-secondary-container': '#714d00',
  'inverse-primary': '#6fd5e2',
  'on-primary-fixed-variant': '#004f56',
  'on-primary': '#ffffff',
  'surface-tint': '#006972',
  'on-secondary-fixed': '#281900',
  'surface-container-high': '#e2e9ed',
  'secondary': '#7e5700',
  'outline': '#6d797b',
  'on-secondary': '#ffffff',
  'on-error-container': '#93000a',
  'outline-variant': '#bdc9ca',
  'on-background': '#161d20',
  'error': '#ba1a1a',
  'on-surface-variant': '#3d494a',
  'tertiary-container': '#5f7695',
  'error-container': '#ffdad6',
  'surface': '#f3fafe',
  'secondary-container': '#fdbe51',
  'inverse-on-surface': '#ebf2f6',
  'surface-container-highest': '#dce4e7'
};

/** '#00666f' -> '0 102 111' (canaux RVB pour rgb(var(--x) / alpha)). */
function toChannels(hex) {
  const h = hex.replace('#', '');
  return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)).join(' ');
}

module.exports = { light, toChannels };
