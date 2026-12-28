<script setup>
import { computed } from 'vue';
import { TYPES, dateAt, displayDate } from './snapshot.js';

// 分享内容正文：分享页和对话框里的预览共用。
const props = defineProps({ snapshot: { type: Object, required: true }, preview: Boolean });
const prefix = props.preview ? 'preview-day-' : 'shared-day-';
const days = computed(() => {
  const { a, c, s } = props.snapshot;
  const list = Array.from({ length: c }, (_, i) => ({
    id: prefix + i, title: '第 ' + (i + 1) + ' 天', date: s ? dateAt(s, i) : '', rows: a.filter((row) => row[0] === i),
  }));
  const outside = a.filter((row) => row[0] >= c).map(([day, time, title, ...rest]) => [day, time, '第 ' + (day + 1) + ' 天 · ' + title, ...rest]);
  if (outside.length) list.push({ id: '', title: '日期范围外的安排', date: '', rows: outside });
  return list;
});

function jump(id) {
  const section = document.getElementById(id);
  if (!section) return;
  section.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  section.querySelector('h2').focus({ preventScroll: true });
}
</script>

<template>
  <article class="share-article">
    <header class="share-heading">
      <span class="share-kicker">行程分享 <span aria-hidden="true">/</span> 只读</span>
      <h1>{{ snapshot.t }}</h1>
      <p class="share-destination">{{ snapshot.d }}</p>
      <div class="share-facts"><span>{{ snapshot.c }} 天行程</span><span>{{ snapshot.s ? snapshot.s + ' 至 ' + snapshot.e : '出行日期未公开' }}</span><span v-if="snapshot.b">总预算 ¥{{ Number(snapshot.b).toLocaleString('zh-CN', { maximumFractionDigits: 2 }) }}</span></div>
      <p v-if="snapshot.n" class="share-intro">{{ snapshot.n }}</p>
    </header>
    <nav v-if="snapshot.p && snapshot.c > 1" class="share-day-nav od-rail" aria-label="跳转到某一天"><button v-for="i in snapshot.c" :key="i" type="button" :data-share-day="prefix + (i - 1)" @click="jump(prefix + (i - 1))">第 {{ i }} 天</button></nav>
    <div class="share-days">
      <template v-if="snapshot.p">
        <section v-for="day in days" :id="day.id || null" :key="day.id" class="share-day" :aria-labelledby="day.id ? day.id + '-title' : null">
          <header><h2 :id="day.id ? day.id + '-title' : null" :tabindex="day.id ? -1 : null">{{ day.title }}</h2><time v-if="day.date" :datetime="day.date">{{ displayDate(day.date) }}</time></header>
          <ol v-if="day.rows.length" class="share-activities"><li v-for="(row, i) in day.rows" :key="i"><span class="share-activity-time">{{ row[1] || '时间待定' }}</span><div class="od-field share-activity-copy"><span class="share-activity-title">{{ row[2] }}</span><span class="share-activity-type">{{ TYPES[row[3]] }}</span><p v-if="row[4]">{{ row[4] }}</p></div></li></ol>
          <p v-else class="share-day-empty">这一天暂未安排活动</p>
        </section>
      </template>
      <section v-else class="share-day"><h2>每日安排未公开</h2><p class="share-day-empty">分享者仅公开了这段旅行的基本信息。</p></section>
    </div>
    <footer class="share-footnote"><p>这是分享时保存的行程副本，可能与后续安排不同。</p><p>由分享者提供内容，出发前请自行确认营业时间、交通与预订信息。</p></footer>
  </article>
</template>
