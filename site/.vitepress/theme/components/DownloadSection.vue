<script setup>
import { ArrowUpRight, Download } from '@lucide/vue'
import { betaVersion, repository } from '../siteContent'
import { content } from '../sitePreferences'

const asset = `${repository}/releases/download/v${betaVersion}/RxnCanvas-${betaVersion}`
</script>

<template>
  <section id="download" class="wrap download" :aria-label="content.download.title">
    <div class="product-name">
      <img src="/assets/rxncanvas-icon.svg" alt="" width="81" height="81">
      <h1>Rxn<span>Canvas</span></h1>
    </div>
    <p class="tagline"><span v-for="line in content.download.tagline" :key="line">{{ line }}</span></p>
    <div class="platforms">
      <a class="primary-action" :href="`${asset}-arm64.dmg`">
        <Download :size="18" aria-hidden="true" /> macOS <span>Apple Silicon</span>
      </a>
      <a class="primary-action" :href="`${asset}-windows-x64-setup.exe`">
        <Download :size="18" aria-hidden="true" /> Windows <span>x64</span>
      </a>
    </div>
    <div class="download-links">
      <a class="text-link" :href="`${repository}/blob/main/docs/user/macos-unsigned-beta.md`" target="_blank" rel="noreferrer">
        {{ content.download.guide }}<ArrowUpRight :size="15" aria-hidden="true" />
      </a>
      <a class="text-link" :href="`${repository}/releases`" target="_blank" rel="noreferrer">
        {{ content.download.releases }}<ArrowUpRight :size="15" aria-hidden="true" />
      </a>
    </div>
  </section>
</template>
