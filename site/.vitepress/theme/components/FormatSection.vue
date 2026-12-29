<script setup>
import { ref } from 'vue'
import { ArrowUpRight, HardDrive, Maximize2 } from '@lucide/vue'
import { repository } from '../siteContent'
import { content } from '../sitePreferences'
import ImageViewer from './ImageViewer.vue'

const viewer = ref(null)
const inputs = [
  { name: 'Gaussian', extensions: '.log  .out', support: 'experimental' },
  { name: 'ORCA', extensions: '.out', support: 'experimental' },
  { name: 'XYZ', extensions: '.xyz', support: 'basic' },
  { name: 'ASE extxyz', extensions: '.extxyz', support: 'basic' }
]
</script>

<template>
  <section id="formats" class="wrap formats" :aria-label="content.header.formats">
    <div class="inputs">
      <h2>{{ content.formats.input }}</h2>
      <dl>
        <div v-for="file in inputs" :key="file.name">
          <dt>{{ file.name }}</dt>
          <dd class="extensions">{{ file.extensions }}</dd>
          <dd>{{ content.formats[file.support] }}</dd>
        </div>
      </dl>
      <a class="text-link" :href="`${repository}/blob/main/docs/user/supported-import-formats.md`" target="_blank" rel="noreferrer">
        {{ content.formats.limits }}<ArrowUpRight :size="16" aria-hidden="true" />
      </a>
    </div>
    <div class="outputs">
      <h2>{{ content.formats.output }}</h2>
      <button class="chart" type="button" :aria-label="`${content.preview.expand} · ${content.formats.chart}`" @click="viewer.open($event)">
        <img src="/assets/export-path.png" :alt="content.formats.chart" width="3522" height="1960" loading="lazy">
        <Maximize2 :size="16" aria-hidden="true" />
      </button>
      <dl>
        <div v-for="type in ['png', 'cdxml', 'xlsx']" :key="type">
          <dt>{{ type.toUpperCase() }}</dt>
          <dd>{{ content.formats[type] }}</dd>
        </div>
      </dl>
      <ImageViewer ref="viewer" src="/assets/export-path.png" :alt="content.formats.chart" />
    </div>
    <div id="privacy" class="local">
      <HardDrive :size="27" aria-hidden="true" />
      <h2>{{ content.formats.local }}</h2>
      <p>{{ content.formats.detail }}</p>
    </div>
  </section>
</template>
