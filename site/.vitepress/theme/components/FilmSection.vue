<script setup>
import { nextTick, onBeforeUnmount, ref } from 'vue'
import { Play } from '@lucide/vue'
import { content } from '../sitePreferences'

const video = ref(null)
const poster = '/assets/rxncanvas-m6-v4-poster.png'
const download = '/assets/rxncanvas-m6-v4.mp4'
const compact = '/assets/rxncanvas-m6-v4-720.mp4'
const started = ref(false)
const failed = ref(false)
let smallerSource
let bufferTimer

function cancelSwitch() {
  clearTimeout(bufferTimer)
}

onBeforeUnmount(cancelSwitch)

function playSource(player, src) {
  const position = player.currentTime
  player.src = src
  if (position > 0) player.currentTime = position
  player.play().catch(() => {
    failed.value = Boolean(player.error)
  })
}

async function playFilm() {
  started.value = true
  await nextTick()
  const player = video.value
  player.focus({ preventScroll: true })
  const av1 = player.canPlayType('video/mp4; codecs="av01.0.09M.08, mp4a.40.2"')
  const hd = av1 ? '/assets/rxncanvas-m6-v4-av1.mp4' : download
  const low = av1 ? '/assets/rxncanvas-m6-v4-720-av1.mp4' : compact
  const connection = navigator.connection
  const limited = connection?.saveData || connection?.downlink < (av1 ? 1.3 : 3)
  smallerSource = limited ? null : low
  playSource(player, limited ? low : hd)
}

function onWaiting() {
  const player = video.value
  if (!smallerSource || player.seeking || !player.currentTime) return
  cancelSwitch()
  bufferTimer = setTimeout(() => {
    if (player.paused || player.seeking || player.readyState >= player.HAVE_FUTURE_DATA) return
    playSource(player, smallerSource)
    smallerSource = null
  }, 2500)
}

function onError() {
  cancelSwitch()
  const player = video.value
  if (player.getAttribute('src') === compact) {
    failed.value = true
    return
  }
  smallerSource = null
  playSource(player, compact)
}
</script>

<template>
  <section id="film" class="wrap film" :aria-label="content.film.title">
    <button v-if="!started" class="film-cover" type="button" :aria-label="content.film.play" @click="playFilm">
      <img :src="poster" alt="" width="1920" height="1080" loading="lazy" />
      <span class="film-play"><Play size="42%" fill="currentColor" aria-hidden="true" /></span>
    </button>
    <video v-else ref="video" :poster="poster" :aria-label="content.film.title" controls playsinline
      @waiting="onWaiting" @playing="cancelSwitch" @pause="cancelSwitch" @seeking="cancelSwitch" @error="onError" />
    <a v-if="failed" class="text-link" :href="download" download>{{ content.film.download }}</a>
  </section>
</template>
