import { useTaskTypes } from '../core/taskTypes';

/**
 * 任务类型下拉框的选项：任务类型列表（可在“任务类型管理”里改）+ “自定义...”。
 * 旧任务的类型（如“工作”或已被删掉的类型）不在列表里时额外显示一项，编辑时不会被悄悄改掉。
 */
export default function TaskTypeOptions({ current }: { current?: string }) {
  const types = useTaskTypes();
  return (
    <>
      {current && current !== 'custom' && !types.includes(current) && (
        <option value={current}>{current}（旧类型）</option>
      )}
      {types.map(t => (
        <option key={t} value={t}>{t}</option>
      ))}
      <option value="custom">自定义...</option>
    </>
  );
}
