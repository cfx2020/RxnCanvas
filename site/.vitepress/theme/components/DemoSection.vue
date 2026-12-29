<script setup>
import { computed, ref, watch } from 'vue'
import { Box, ChartLine, Maximize2, MoveHorizontal, Table2, Workflow } from '@lucide/vue'
import { content, theme } from '../sitePreferences'
import ImageViewer from './ImageViewer.vue'

const groups = [
  { id: 'canvas', icon: Workflow, views: ['workbench-path', 'source-inspection'] },
  { id: 'table', icon: Table2, views: ['energy-table', 'energy-absolute'] },
  { id: 'comparison', icon: ChartLine, views: ['path-comparison', 'path-branches'] },
  { id: 'structures', icon: Box, views: ['structure-inspection'] }
]
const active = ref(0)
const current = computed(() => groups[active.value])
const view = ref(groups[0].views[0])
const src = computed(() => `/assets/${view.value}${theme.value === 'dark' ? '-dark' : ''}.png`)
const alt = computed(() => content.value.preview.views[view.value][1])
const viewer = ref(null)
const panel = ref(null)

watch(view, name => {
  // On a phone, start with the relevant inspector or the first column of the table.
  const showInspector = name === 'source-inspection' || name === 'path-branches' || name === 'path-comparison'
  panel.value.scrollLeft = showInspector ? panel.value.scrollWidth : 0
}, { flush: 'post' })

function selectTab(index) {
  if (index === active.value) return
  active.value = index
  view.value = current.value.views[0]
}

function moveTab(event) {
  const next = {
    ArrowRight: (active.value + 1) % groups.length,
    ArrowLeft: (active.value + groups.length - 1) % groups.length,
    Home: 0,
    End: groups.length - 1
  }[event.key]
  if (next === undefined) return
  event.preventDefault()
  selectTab(next)
  event.currentTarget.children[next].focus()
}
</script>

<template>
  <section id="demo" class="wrap demo" :aria-label="content.preview.title">
    <div class="preview-frame">
      <div class="preview-bar">
        <div class="preview-tabs" role="tablist" :aria-label="content.preview.title" @keydown="moveTab">
          <button v-for="(group, index) in groups" :id="`tab-${group.id}`" :key="group.id" type="button"
            role="tab" :aria-selected="index === active" :tabindex="index === active ? 0 : -1"
            aria-controls="preview-panel" @click="selectTab(index)">
            <component :is="group.icon" :size="18" aria-hidden="true" />{{ content.preview[group.id] }}
          </button>
        </div>
        <div v-if="current.views.length > 1" class="view-toggle" role="group" :aria-label="content.preview[current.id]">
          <button v-for="name in current.views" :key="name" type="button" :aria-pressed="name === view" @click="view = name">
            {{ content.preview.views[name][0] }}
          </button>
        </div>
        <span class="swipe-hint"><MoveHorizontal :size="15" aria-hidden="true" />{{ content.preview.swipe }}</span>
        <button type="button" class="expand" :aria-label="content.preview.expand" :title="content.preview.expand" @click="viewer.open()">
          <Maximize2 :size="18" aria-hidden="true" />
        </button>
      </div>
      <div id="preview-panel" ref="panel" role="tabpanel" :aria-labelledby="`tab-${current.id}`">
        <button type="button" class="preview-image" :class="view" :aria-label="`${content.preview.expand} · ${alt}`" @click="viewer.open($event)">
          <img :key="src" :src="src" :alt="alt" width="3840" height="1976" fetchpriority="high" draggable="false">
        </button>
      </div>
    </div>
    <ImageViewer ref="viewer" :src="src" :alt="alt" />
  </section>
</template>
