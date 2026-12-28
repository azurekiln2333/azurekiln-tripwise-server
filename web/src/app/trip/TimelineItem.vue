<script setup>
import { computed } from 'vue';
import AppIcon from '../components/AppIcon.vue';
import CheckButton from '../components/CheckButton.vue';
import ConfirmButton from '../components/ConfirmButton.vue';
import { TYPE } from '../constants.js';
import { monthDay } from '../format.js';
import { openActivity } from '../overlays.js';
import { endpoints, locLabel, transportForDay } from '../planning.js';
import { S } from '../store.js';
import { deleteItem, toggleItem } from '../trip.js';

// position 是它在当天自有安排里的序号；跨天交通在其他天联动显示，不能在那里移动或删除。
const props = defineProps({
  trip: { type: Object, required: true },
  activity: { type: Object, required: true },
  day: { type: [Number, String], required: true },
  position: { type: Number, default: -1 },
  count: { type: Number, default: 0 },
});
defineEmits(['move']);
const a = computed(() => props.activity);
const type = computed(() => (TYPE[props.activity.type] ? props.activity.type : 'sightseeing'));
const linked = computed(() => props.day !== 'out' && props.activity.dayIndex !== props.day);
const route = computed(() => endpoints(props.activity));
const timing = computed(() => transportForDay(props.trip, props.activity, props.day));
const ticket = computed(() => {
  const info = props.activity.ticketInfo;
  if (!info) return [];
  const parts = [];
  const day = (date) => (date ? monthDay(String(date).slice(0, 10)) : '不限');
  if (info.price != null && String(info.price) !== '') parts.push({ icon: 'ticket', text: (info.currency || 'CNY') + ' ' + info.price });
  if (info.validFrom || info.validUntil) parts.push({ icon: 'calendar', text: '有效期 ' + day(info.validFrom) + ' – ' + day(info.validUntil) });
  if (info.reservationRequired) parts.push({ icon: 'clock', text: '需提前 ' + (info.reservationAdvanceDays || 1) + ' 天预约' });
  return parts;
});
</script>

<template>
  <div :class="['tl-item', a.done && 'is-done', linked && 'is-linked']" :style="'--dot:var(--t-' + type + ')'" :data-activity-id="a.id">
    <span :class="['time', !a.time && 'none']">{{ a.time || '待定' }}</span><span class="rail"><i></i></span>
    <div class="tl-card">
      <CheckButton data-act="toggle-activity" :data-id="a.id" :checked="a.done" :label="'标记完成:' + a.title" @click="toggleItem('activities', a.id, '/activities/', 'activity')" />
      <div class="od-fill">
        <p class="item-title">{{ a.title }}</p>
        <p v-if="a.description" class="tl-desc">{{ a.description }}</p>
        <div v-if="type === 'location'" class="tl-sub-tags"><span v-if="a.locationTag" class="tag" style="--dot:var(--t-location)"><AppIcon name="pin" />{{ locLabel(a.locationTag) }}</span><span v-if="a.address"><AppIcon name="pin" />{{ a.address }}</span></div>
        <template v-else-if="type === 'transport'">
          <div class="tl-route"><template v-if="route.from"><span class="endpoint">{{ route.from }}</span><span class="leg"><AppIcon name="arrow" /></span></template><span v-if="route.to" class="endpoint">{{ route.to }}</span><span v-if="a.vehicleNumber" class="leg"><AppIcon name="train" />{{ a.vehicleNumber }}</span></div>
          <div v-if="timing" class="tl-meta"><span><AppIcon name="clock" />{{ timing }}</span></div>
        </template>
        <div v-else-if="type === 'hotel'" class="tl-meta"><span v-if="a.address"><AppIcon name="pin" />{{ a.address }}</span><span v-if="a.checkInTime"><AppIcon name="clock" />入住 {{ a.checkInTime }}</span><span v-if="a.checkOutTime">退房 {{ a.checkOutTime }}</span></div>
        <div v-else-if="a.address" class="tl-meta"><span><AppIcon name="pin" />{{ a.address }}</span></div>
        <details v-if="type === 'sightseeing' && ticket.length" class="ticket-box"><summary><AppIcon name="ticket" />门票信息</summary><div class="ticket-body"><span><span v-for="part in ticket" :key="part.icon"><AppIcon :name="part.icon" />{{ part.text }}</span></span></div></details>
        <p v-if="a.note" class="item-note">{{ a.note }}</p>
        <span class="tl-sub-tags"><span class="tag tag-dot" :style="'--dot:var(--t-' + type + ')'">{{ TYPE[type].label }}</span><span v-if="day === 'out'" class="tag">第 {{ a.dayIndex + 1 }} 天</span><span v-if="linked" class="tag is-linked-tag"><AppIcon name="route" />来自第 {{ a.dayIndex + 1 }} 天</span></span>
      </div>
      <div class="tl-card-actions">
        <template v-if="day !== 'out' && !linked">
          <button type="button" class="icon-btn" data-act="move-act-up" :data-id="a.id" :disabled="position === 0" :aria-label="'上移:' + a.title" @click="$emit('move', -1)"><AppIcon name="left" /></button>
          <button type="button" class="icon-btn" data-act="move-act-down" :data-id="a.id" :disabled="position === count - 1" :aria-label="'下移:' + a.title" @click="$emit('move', 1)"><AppIcon name="right" /></button>
        </template>
        <button v-if="linked" type="button" class="icon-btn" data-act="day" :data-day="a.dayIndex" :aria-label="'跳转到第 ' + (a.dayIndex + 1) + ' 天'" @click="S.day = a.dayIndex"><AppIcon name="arrow" /></button>
        <button type="button" class="icon-btn" data-act="edit-activity" :data-id="a.id" :aria-label="'编辑:' + a.title" @click="openActivity(a.id)"><AppIcon name="edit" /></button>
        <ConfirmButton v-if="!linked" class="icon-btn" data-act="del-activity" :data-id="a.id" :label="'删除:' + a.title" :action="() => deleteItem('activities', a.id, '/activities/', '#act-title', '安排已删除')" />
      </div>
    </div>
  </div>
</template>
