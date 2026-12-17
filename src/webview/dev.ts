import { installDevHost } from './dev/devHost';

import './dev/devTheme.css';

const layout = new URLSearchParams(location.search).get('layout');
if (layout) {
    document.body.dataset.layout = layout;
}
installDevHost();
await import('./main');
