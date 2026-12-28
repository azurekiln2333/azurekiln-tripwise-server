<script setup>
import { computed } from 'vue';
import AppIcon from '../components/AppIcon.vue';
import FormField from '../components/FormField.vue';
import { LOC_TAGS } from '../constants.js';
import { locLabel } from '../planning.js';

// 不同类型的安排显示不同字段。
const props = defineProps({
  type: { type: String, required: true },
  form: { type: Object, required: true },
  ticketOpen: Boolean,
  submit: { type: Function, default: null },
});
const MODES = ['高铁', '飞机', '机场大巴', '地铁', '火车', '轮船', '自驾'];
const tagOptions = [{ value: '', label: '未设置' }, ...Object.keys(LOC_TAGS).map((k) => ({ value: k, label: locLabel(k) }))];
const titleHint = computed(() => ({ location: '例如:杭州东站', hotel: '例如:祇园町屋民宿' })[props.type] || '例如:清水寺');
const f = props.form;
</script>

<template>
  <template v-if="type === 'transport'">
    <FormField v-bind="f.bind('title')" label="交通方式" placeholder="例如:高铁 / 航班 / 机场大巴" maxlength="60" list="dl-transport-modes" @enter="submit" />
    <datalist id="dl-transport-modes"><option v-for="m in MODES" :key="m" :value="m"></option></datalist>
    <div class="form-grid"><FormField v-bind="f.bind('from')" label="起点" placeholder="例如:上海虹桥" maxlength="60" list="dl-trip-places" /><FormField v-bind="f.bind('to')" label="终点" placeholder="例如:杭州东" maxlength="60" list="dl-trip-places" /></div>
    <FormField v-bind="f.bind('vehicle')" label="车次 / 线路" opt placeholder="例如:G103、地铁 2 号线" maxlength="40" />
    <div class="form-grid"><FormField v-bind="f.bind('dep-date')" label="出发日期" type="date" /><FormField v-bind="f.bind('dep-time')" label="出发时间" type="time" opt /></div>
    <div class="form-grid"><FormField v-bind="f.bind('arr-date')" label="到达日期" type="date" /><FormField v-bind="f.bind('arr-time')" label="到达时间" type="time" opt /></div>
    <FormField v-bind="f.bind('desc')" label="乘车说明" tag="textarea" opt maxlength="300" rows="2" />
  </template>
  <template v-else>
    <FormField v-bind="f.bind('title')" :label="type === 'hotel' ? '住宿名称' : '地点名称'" :placeholder="titleHint" maxlength="60" @enter="submit" />
    <FormField v-if="type === 'location'" v-bind="f.bind('loc-tag')" label="地点标签" tag="select" :options="tagOptions" />
    <FormField v-if="type !== 'free'" v-bind="f.bind('address')" label="地址" opt :placeholder="type === 'hotel' ? '例如:上海市黄浦区南京东路 100 号' : '例如:北京市故宫博物院'" maxlength="120" />
    <div v-if="type === 'hotel'" class="form-grid"><FormField v-bind="f.bind('checkin')" label="入住时间" type="time" opt /><FormField v-bind="f.bind('checkout')" label="退房时间" type="time" opt /></div>
    <FormField v-else v-bind="f.bind('time')" label="时间" type="time" opt />
    <details v-if="type === 'sightseeing'" class="ticket-box" :open="ticketOpen">
      <summary><AppIcon name="ticket" />门票信息（选填）</summary>
      <div class="ticket-body">
        <div class="form-grid"><FormField v-bind="f.bind('tk-price')" label="票价" type="number" opt placeholder="0" min="0" step="0.01" inputmode="decimal" /><FormField v-bind="f.bind('tk-currency')" label="币种" maxlength="8" autocapitalize="characters" /></div>
        <div class="form-grid"><FormField v-bind="f.bind('tk-from')" label="有效期起" type="date" opt /><FormField v-bind="f.bind('tk-until')" label="有效期止" type="date" opt /></div>
        <div class="ticket-box check-row"><input :id="f.id('tk-req')" v-model="f.values['tk-req']" type="checkbox"><label :for="f.id('tk-req')">需提前预约</label></div>
        <FormField v-bind="f.bind('tk-days')" label="提前天数" type="number" opt placeholder="例如:7" min="1" max="365" step="1" inputmode="numeric" />
      </div>
    </details>
    <FormField v-bind="f.bind('desc')" label="描述" tag="textarea" opt maxlength="1000" rows="3" />
  </template>
  <FormField v-bind="f.bind('note')" label="备注" opt placeholder="例如:早去人少" maxlength="300" @enter="submit" />
</template>
