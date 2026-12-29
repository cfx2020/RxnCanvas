<script setup>
import { ArrowUp } from '@lucide/vue'
import { repository } from '../siteContent'
import { content } from '../sitePreferences'

</script>

<template>
  <footer class="wrap site-footer">
    <span>RxnCanvas</span>
    <a :href="repository" target="_blank" rel="noreferrer">GitHub</a>
    <a :href="`${repository}/blob/main/PRIVACY.md`" target="_blank" rel="noreferrer">{{ content.footer.privacy }}</a>
    <a :href="`${repository}/blob/main/LICENSE`" target="_blank" rel="noreferrer">{{ content.footer.license }}</a>
    <a href="#top" :aria-label="content.footer.back"><ArrowUp :size="18" aria-hidden="true" /></a>
  </footer>
</template>
