<script setup>
import SiteHeader from './SiteHeader.vue'
import DownloadSection from './DownloadSection.vue'
import DemoSection from './DemoSection.vue'
import WorkflowSection from './WorkflowSection.vue'
import FilmSection from './FilmSection.vue'
import FormatSection from './FormatSection.vue'
import SiteFooter from './SiteFooter.vue'
</script>

<template>
  <div id="top" class="rxn-site">
    <SiteHeader />
    <main>
      <DownloadSection />
      <DemoSection />
      <WorkflowSection />
      <FilmSection />
      <FormatSection />
    </main>
    <SiteFooter />
  </div>
</template>
