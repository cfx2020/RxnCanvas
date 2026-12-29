<script setup>
import { onMounted, ref } from 'vue'
import { ArrowUpRight, Menu, Moon, Sun, X } from '@lucide/vue'
import { repository } from '../siteContent'
import { content, initializeSitePreferences, language, theme, toggleLanguage, toggleTheme } from '../sitePreferences'

const menuOpen = ref(false)
const menuButton = ref(null)

function dismissMenu() {
  if (!menuOpen.value) return
  menuOpen.value = false
  menuButton.value.focus()
}

onMounted(initializeSitePreferences)
</script>

<template>
  <header class="site-header" @keydown.esc="dismissMenu" @focusout="!$event.currentTarget.contains($event.relatedTarget) && (menuOpen = false)">
    <div class="wrap header-inner">
      <a class="brand" href="#top" :aria-label="content.header.home" @click="menuOpen = false">
        <img src="/assets/rxncanvas-icon.svg" alt="" width="36" height="36">
        RxnCanvas
      </a>
      <div class="preferences">
        <a class="github" :href="repository" target="_blank" rel="noreferrer"
          :aria-label="content.header.github" @click="menuOpen = false"></a>
        <button type="button" :aria-label="content.header.language" @click="toggleLanguage">
          {{ language === 'zh' ? 'EN' : '中文' }}
        </button>
        <button type="button" :aria-label="theme === 'dark' ? content.header.light : content.header.dark" @click="toggleTheme">
          <Sun v-if="theme === 'dark'" :size="20" aria-hidden="true" />
          <Moon v-else :size="19" aria-hidden="true" />
        </button>
        <button ref="menuButton" class="menu-button" type="button" aria-controls="site-nav" :aria-expanded="menuOpen"
          :aria-label="menuOpen ? content.header.close : content.header.menu" @click="menuOpen = !menuOpen">
          <X v-if="menuOpen" :size="22" aria-hidden="true" />
          <Menu v-else :size="22" aria-hidden="true" />
        </button>
      </div>
      <nav id="site-nav" :class="{ 'is-open': menuOpen }" :aria-label="content.header.nav" @click="menuOpen = false">
        <a v-for="id in ['demo', 'workflow', 'formats', 'privacy']" :key="id" :href="`#${id}`">{{ content.header[id] }}</a>
        <a :href="`${repository}/tree/main/docs/user`" target="_blank" rel="noreferrer">
          {{ content.header.docs }} <ArrowUpRight :size="15" aria-hidden="true" />
        </a>
      </nav>
    </div>
    <div v-if="menuOpen" class="menu-dismiss" aria-hidden="true" @click="menuOpen = false"></div>
  </header>
</template>
