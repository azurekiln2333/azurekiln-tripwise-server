<script setup>
import DetailList from '../components/DetailList.vue';
import DialogFrame from '../components/DialogFrame.vue';
import { openEditor } from '../dialog.js';

defineProps({ item: { type: Object, required: true } });
</script>

<template>
  <DialogFrame title="目的地详情" cancel="关闭">
    <DetailList :items="[['目的地', item.name], ['所属地区', item.region], ['介绍', item.summary], ['最佳季节', item.bestSeason], ['建议天数', item.suggestedDays == null ? '' : item.suggestedDays + ' 天'], ['标签', (item.tags || []).join('、')], ['发布状态', item.published === false ? '草稿' : '已发布']]" />
    <h3 class="h3">推荐亮点</h3>
    <ul v-if="item.highlights?.length" class="admin-detail-list"><li v-for="h in item.highlights" :key="h"><span>{{ h }}</span></li></ul>
    <p v-else class="small muted">尚未填写亮点。</p>
    <h3 class="h3">每日安排</h3>
    <template v-if="item.dailyPlan?.length"><template v-for="(day, i) in item.dailyPlan" :key="i"><h4 class="admin-day-head">第 {{ i + 1 }} 天</h4><p class="admin-detail-copy">{{ (day || []).join('；') }}</p></template></template>
    <p v-else class="small muted">尚未填写每日安排。</p>
    <template #action><button type="button" class="btn btn-primary" data-action="edit" data-kind="destinations" :data-id="item.id" @click="openEditor('destinations', item.id)">编辑目的地</button></template>
  </DialogFrame>
</template>
