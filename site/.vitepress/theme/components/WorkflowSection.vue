<script setup>
import { ArrowRight, ChartLine, FileDown, FileInput, Workflow } from '@lucide/vue'
import { content } from '../sitePreferences'

const icons = [FileInput, Workflow, ChartLine, FileDown]
</script>

<template>
  <section id="workflow" class="wrap workflow" :aria-label="content.header.workflow">
    <ol>
      <li v-for="([title, description], index) in content.workflow" :key="title">
        <span class="step-icon"><component :is="icons[index]" :size="26" aria-hidden="true" /></span>
        <h2>{{ title }}</h2>
        <p>{{ description }}</p>
        <ArrowRight v-if="index < icons.length - 1" class="step-arrow" :size="24" aria-hidden="true" />
      </li>
    </ol>
  </section>
</template>
