<script setup>
import { nextTick, ref } from 'vue'
import { X, ZoomIn, ZoomOut } from '@lucide/vue'
import { content } from '../sitePreferences'

defineProps({ src: String, alt: String })
const dialog = ref(null)
const viewport = ref(null)
const zoomed = ref(false)

async function zoomIn(event) {
  let x = 0.5
  let y = 0.5
  if (event.target instanceof HTMLImageElement && event.detail) {
    const bounds = event.target.getBoundingClientRect()
    x = (event.clientX - bounds.left) / bounds.width
    y = (event.clientY - bounds.top) / bounds.height
  }
  zoomed.value = true
  await nextTick()
  const area = viewport.value
  const image = area.querySelector('img')
  if (!image.complete) await image.decode()
  area.scrollLeft = area.scrollWidth * x - area.clientWidth / 2
  area.scrollTop = area.scrollHeight * y - area.clientHeight / 2
}

function changeScale(event) {
  if (zoomed.value) zoomed.value = false
  else zoomIn(event)
}

function open(event) {
  dialog.value.showModal()
  if (event && window.matchMedia('(max-width: 700px)').matches) zoomIn(event)
}

defineExpose({ open })
</script>

<template>
  <dialog ref="dialog" class="viewer" :aria-label="alt" @click.self="dialog.close()" @close="zoomed = false">
    <div class="viewer-tools">
      <button type="button" :aria-label="zoomed ? content.preview.fit : content.preview.zoom" @click="changeScale">
        <ZoomOut v-if="zoomed" :size="20" aria-hidden="true" />
        <ZoomIn v-else :size="20" aria-hidden="true" />
      </button>
      <button autofocus type="button" :aria-label="content.preview.close" @click="dialog.close()">
        <X :size="22" aria-hidden="true" />
      </button>
    </div>
    <div ref="viewport" class="viewer-scroll" :class="{ 'is-zoomed': zoomed }" tabindex="0" @click.self="dialog.close()">
      <img :src="src" :alt="alt" loading="lazy" draggable="false" @click="changeScale">
    </div>
  </dialog>
</template>
