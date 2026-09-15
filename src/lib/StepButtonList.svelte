<script lang="ts">
  import ArrowIcon from './icons/ArrowIcon.svelte'
  // $bindable(): 親コンポーネント(Form.svelte)とstepを双方向バインドするために必要。
  // これがないとbind:step={step}で親から渡された値を子から変更できない。
  let { step = $bindable(), isStepComplete = true }: {step: number, isStepComplete?: boolean} = $props();

  const increaseStep = () => {
    step += 1;
  }

  const decreaseStep = () => {
    step -= 1;
  }
</script>

<div class="step-button-list">
  {#if step != 1}
  <button type="button" onclick="{decreaseStep}" class="btn"><ArrowIcon direction="left" /> 前へ</button>
  {/if}
  {#if step != 3}
  <button type="button" onclick="{increaseStep}" disabled={!isStepComplete} class="btn" class:btn-primary={isStepComplete} class:btn-secondary={!isStepComplete}>次へ <ArrowIcon direction="right" /></button>
  {/if}
</div>

<style>
.step-button-list {
  margin-bottom: 1.5rem;
}
</style>
