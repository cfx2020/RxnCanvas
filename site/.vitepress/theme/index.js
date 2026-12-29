import { Content, useData } from 'vitepress'
import { h } from 'vue'
import './styles.css'
import HomePage from './components/HomePage.vue'

export default {
  Layout() {
    const { page } = useData()
    return page.value.isNotFound
      ? h('main', { class: 'not-found' }, [h('h1', '404'), h('a', { href: '/' }, '返回 RxnCanvas 首页')])
      : h(Content)
  },
  enhanceApp({ app }) {
    app.component('HomePage', HomePage)
  }
}
