<script setup>
import { computed } from 'vue';
import { focusSoon } from '../../shared/focus.js';
import AppIcon from '../components/AppIcon.vue';
import ConfirmButton from '../components/ConfirmButton.vue';
import FavoriteButton from '../components/FavoriteButton.vue';
import PhotoImage from '../components/PhotoImage.vue';
import { PHOTOS, TAG_FILTERS } from '../constants.js';
import { toast } from '../feedback.js';
import { go } from '../nav.js';
import { S, TW } from '../store.js';

const list = computed(() => {
  const query = S.destQ.trim().toLowerCase();
  return (S.catalog || []).filter((d) => {
    if (S.favOnly && !S.favs.includes(d.id)) return false;
    if (S.destTag !== '全部' && !d.tags.includes(S.destTag)) return false;
    return !query || [d.name, d.region, d.summary, d.bestSeason, ...d.tags, ...d.highlights].join(' ').toLowerCase().includes(query);
  });
});
const noFavorites = computed(() => S.favOnly && !S.favs.length);

function reset() {
  S.destQ = '';
  S.destTag = '全部';
  S.favOnly = false;
  focusSoon('#dest-q');
}
async function clearFavorites() {
  S.favs = (await TW.put('/api/favorites', { ids: [] })).ids;
  toast('收藏已清空');
}
</script>

<template>
  <div class="wrap">
    <section class="page-head"><div class="od-stack"><span class="eyebrow">目的地</span><h1 class="h1">探索目的地</h1><p id="dest-sub" class="lead">{{ (S.catalog || []).length }} 个精选目的地,你收藏了 {{ S.favs.length }} 个。</p></div></section>
    <div class="filters">
      <div class="search"><AppIcon name="search" /><label class="sr-only" for="dest-q">搜索目的地</label><input id="dest-q" class="input" type="search" :value="S.destQ" placeholder="搜城市、地区或关键词,比如「日落」" autocomplete="off" @input="S.destQ = $event.target.value"></div>
      <div class="od-rail" role="group" aria-label="按标签筛选">
        <button v-for="tag in TAG_FILTERS" :key="tag" type="button" class="chip" data-act="dest-tag" :data-tag="tag" :aria-pressed="S.destTag === tag ? 'true' : 'false'" @click="S.destTag = tag">{{ tag }}</button>
        <button type="button" class="chip" data-act="fav-only" :aria-pressed="S.favOnly ? 'true' : 'false'" @click="S.favOnly = !S.favOnly"><AppIcon name="heart" />只看收藏</button>
      </div>
    </div>
    <div id="dest-results" style="margin-top:24px" aria-live="polite">
      <div v-if="S.favOnly && S.favs.length" class="od-row" style="justify-content:space-between;margin-bottom:16px"><span class="muted small">收藏夹里有 {{ S.favs.length }} 个目的地</span><ConfirmButton class="btn btn-quiet" data-act="clear-favs" confirm-text="确认清空" busy-text="清空中…" :action="clearFavorites"><AppIcon name="trash" /><span>清空收藏</span></ConfirmButton></div>
      <div v-if="!list.length" class="empty">
        <AppIcon name="compass" />
        <h2 class="h3">{{ noFavorites ? '收藏夹还是空的' : '没有找到匹配的目的地' }}</h2>
        <p>{{ noFavorites ? '点目的地卡片右上角的心形就能收藏。' : '换个关键词,或者清除筛选再看看。' }}</p>
        <button type="button" class="btn btn-ghost" data-act="reset-filters" @click="reset">清除筛选</button>
      </div>
      <div v-else class="od-grid cards">
        <article v-for="d in list" :key="d.id" class="card dest-card hover-lift">
          <button type="button" class="open" data-go="dest" :data-id="d.id" @click="go('dest', { id: d.id })">
            <PhotoImage :photo="PHOTOS[d.id]" ratio="4/3" :fallback="d.name" />
            <span class="body"><span class="name"><b>{{ d.name }}</b><span>{{ d.region }}</span></span><span class="od-clamp-2 muted small">{{ d.summary }}</span><span class="meta"><span><AppIcon name="calendar" />{{ d.bestSeason }}</span><span><AppIcon name="clock" />建议 {{ d.suggestedDays }} 天</span></span><span class="od-cluster" style="--od-gap:6px;margin-top:4px"><span v-for="tag in d.tags" :key="tag" class="tag">{{ tag }}</span></span></span>
          </button>
          <FavoriteButton class="fav-btn" :dest="d" />
        </article>
      </div>
    </div>
  </div>
</template>
