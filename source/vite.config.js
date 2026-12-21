import {defineConfig} from 'vite';
export default defineConfig({base:'./',worker:{format:'es'},build:{target:'esnext',rollupOptions:{input:['index.html','research.html','ai.html']}}});
