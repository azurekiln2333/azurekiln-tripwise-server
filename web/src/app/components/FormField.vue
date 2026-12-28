<script setup>
import AppIcon from './AppIcon.vue';

// 标签、控件、提示和报错的固定组合；maxlength、list 等属性直接落在控件上。
defineOptions({ inheritAttrs: false });
const props = defineProps({
  id: { type: String, required: true },
  label: { type: String, required: true },
  modelValue: { type: [String, Number], default: '' },
  tag: { type: String, default: 'input' },
  type: { type: String, default: 'text' },
  options: { type: Array, default: () => [] },
  placeholder: { type: String, default: null },
  hint: { type: String, default: '' },
  error: { type: String, default: '' },
  invalid: Boolean,
  opt: Boolean,
  srLabel: Boolean,
  wrap: { type: String, default: '' }, // 输入框与右侧按钮（默认插槽）共用的外层 class
  onEnter: { type: Function, default: null },
});
const emit = defineEmits(['update:modelValue']);
const input = (event) => emit('update:modelValue', event.target.value);

function enter(event) {
  // 输入法选词时的回车不提交；多行输入用 Shift+Enter 换行。
  if (!props.onEnter || event.isComposing || event.keyCode === 229) return;
  if (props.tag === 'textarea' && event.shiftKey) return;
  event.preventDefault();
  props.onEnter(event);
}
</script>

<template>
  <div class="field">
    <label :for="id" :class="srLabel ? 'sr-only' : null">{{ opt ? label + ' ' : label }}<span v-if="opt" class="opt">(选填)</span></label>
    <textarea v-if="tag === 'textarea'" :id="id" class="textarea" :aria-describedby="id + '-err'" :aria-invalid="error || invalid ? 'true' : null" v-bind="$attrs" :placeholder="placeholder" :value="modelValue" @input="input" @keydown.enter="enter"></textarea>
    <select v-else-if="tag === 'select'" :id="id" class="select" :aria-describedby="id + '-err'" v-bind="$attrs" :value="modelValue" @change="input">
      <option v-for="o in options" :key="o.value" :value="o.value" :selected="String(o.value) === String(modelValue)">{{ o.label }}</option>
    </select>
    <div v-else-if="wrap" :class="wrap"><input :id="id" class="input" :type="type" :aria-describedby="id + '-err'" :aria-invalid="error || invalid ? 'true' : null" v-bind="$attrs" :value="modelValue" :placeholder="placeholder" @input="input" @keydown.enter="enter"><slot></slot></div>
    <input v-else :id="id" class="input" :type="type" :aria-describedby="id + '-err'" :aria-invalid="error || invalid ? 'true' : null" v-bind="$attrs" :value="modelValue" :placeholder="placeholder" @input="input" @keydown.enter="enter">
    <p v-if="hint" class="hint">{{ hint }}</p>
    <p :id="id + '-err'" class="err" :hidden="!error"><template v-if="error"><AppIcon name="alert" /><span>{{ error }}</span></template></p>
  </div>
</template>
