<script setup>
import { computed } from 'vue';

// 标签、控件、提示和报错的固定组合；maxlength、placeholder 等属性直接落在控件上。
defineOptions({ inheritAttrs: false });
const props = defineProps({
  id: { type: String, required: true },
  label: { type: String, required: true },
  modelValue: { type: [String, Number], default: '' },
  type: { type: String, default: 'text' },
  textarea: Boolean,
  rows: { type: Number, default: 3 },
  options: { type: Array, default: null },
  optional: Boolean,
  hint: { type: String, default: '' },
  error: { type: String, default: '' },
});
const emit = defineEmits(['update:modelValue']);
const input = (event) => emit('update:modelValue', event.target.value);
const control = computed(() => ({
  id: props.id,
  'aria-describedby': (props.hint ? props.id + '-hint ' : '') + props.id + '-error',
  'aria-invalid': props.error ? 'true' : null,
  required: !props.optional,
}));
</script>

<template>
  <div class="field">
    <label :for="id">{{ label }} <span v-if="optional" class="muted">（选填）</span><span v-else aria-hidden="true">*</span></label>
    <select v-if="options" class="select" v-bind="{ ...control, ...$attrs }" :value="modelValue" @change="input"><option v-for="o in options" :key="o.value" :value="o.value" :selected="o.value === modelValue">{{ o.label }}</option></select>
    <textarea v-else-if="textarea" class="textarea" :rows="rows" v-bind="{ ...control, ...$attrs }" :value="modelValue" @input="input"></textarea>
    <input v-else class="input" :type="type" v-bind="{ ...control, ...$attrs }" :value="modelValue" @input="input">
    <p v-if="hint" :id="id + '-hint'" class="hint">{{ hint }}</p>
    <p :id="id + '-error'" class="err" :hidden="!error">{{ error }}</p>
  </div>
</template>
