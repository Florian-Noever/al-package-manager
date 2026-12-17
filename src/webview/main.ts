import { createApp } from 'vue';

import { Layout } from '@shared/dto';
import App from './App.vue';
import { STORE, createStore } from './store';

import './styles/global.css';

const store = createStore(document.body.dataset.layout === Layout.compact ? Layout.compact : Layout.wide);
createApp(App).provide(STORE, store).mount('#app');
store.start();
