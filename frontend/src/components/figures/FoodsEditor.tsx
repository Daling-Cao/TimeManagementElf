// 角色设置页「食物」：添加、删除；名字、单位、emoji / 图标、份量、获得方式、吃的动作、吃完的动作、提示文字；
// 正在使用的角色还显示当前库存。
import React, { useEffect, useState } from 'react';
import { confirmDialog } from '../../core/services/dialogs';
import type { FigureFood, Inventory, RewardTrigger } from '../../pet/figure';
import { TRIGGER_LABELS, newItemId } from '../../pet/figure';
import { ActionPicker, NumberField, TextField, UploadButton } from './fields';
import type { EditorProps } from './ui';
import { button, card, checkerboard, fieldInput, hint, label, readImageFile, smallButton, toggleId } from './ui';

const TRIGGERS = Object.keys(TRIGGER_LABELS) as RewardTrigger[];
const MAX_FOODS = 20;
const MAX_EARN_RULES = 10;

const row: React.CSSProperties = { ...label, flexWrap: 'wrap', padding: '4px 0' };
const rowTitle: React.CSSProperties = { width: '84px', flexShrink: 0 };

const FoodCard: React.FC<EditorProps & { food: FigureFood; inventory: Inventory | null }> = ({
  info,
  food,
  inventory,
  edit,
  call,
  fail,
}) => {
  const fig = info.figure;
  /** 在最新的角色内容上改这一种食物 */
  const patchFood = (mutate: (f: FigureFood) => Partial<FigureFood>, ok?: string) =>
    edit((cur) => ({ foods: cur.foods.map((f) => (f.id === food.id ? { ...f, ...mutate(f) } : f)) }), ok);

  const stock = inventory?.foods.find((f) => f.id === food.id);

  const uploadIcon = async (file: File) => {
    try {
      const { data, ext } = await readImageFile(file);
      // 内置的猫条 / 猫粮图优先于图标：换成自己的图标时先去掉它
      if (food.builtinArt) {
        edit((cur) => ({
          foods: cur.foods.map((f) => {
            if (f.id !== food.id) return f;
            const next = { ...f };
            delete next.builtinArt;
            return next;
          }),
        }));
      }
      call(() => window.figuresAPI!.setFoodIcon(info.id, food.id, data, ext), `「${food.name}」的图标已更新`);
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error));
    }
  };

  const remove = () => {
    if (!confirmDialog(`删除食物「${food.name}」？已经攒下的库存会保留，但菜单里不再能喂它。`)) return;
    edit((cur) => ({ foods: cur.foods.filter((f) => f.id !== food.id) }), `食物「${food.name}」已删除`);
  };

  return (
    <div style={{ ...card, padding: '12px 14px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px', flexWrap: 'wrap' }}>
        <div
          style={{
            ...checkerboard,
            width: '48px',
            height: '48px',
            borderRadius: 'var(--tm-r-md)',
            border: '1px solid var(--tm-border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '26px',
            overflow: 'hidden',
            flexShrink: 0,
          }}
          title={food.builtinArt ? '用内置的图' : food.icon ? '图标' : 'emoji（没有图标时用）'}
        >
          {food.icon && !food.builtinArt ? (
            <img
              src={info.baseUrl + encodeURIComponent(food.icon)}
              alt={food.name}
              style={{ width: '44px', height: '44px', objectFit: 'contain' }}
            />
          ) : (
            food.emoji
          )}
        </div>
        <TextField value={food.name} maxLength={20} width="120px" onCommit={(name) => patchFood(() => ({ name }))} />
        <code style={{ fontSize: '11px', color: 'var(--tm-faint)' }} title="食物 id">
          {food.id}
        </code>
        <span style={{ flex: 1 }} />
        {stock ? (
          <span style={{ fontSize: '12px', color: 'var(--tm-success-strong)' }}>
            库存：{stock.units} {food.unit}
            {food.servingsPerUnit > 1 || stock.servings > 0 ? ` · 已打开还能喂 ${stock.servings} 次` : ''}
            {` · 共得到 ${stock.earned}，喂过 ${stock.fed}`}
          </span>
        ) : inventory ? null : (
          <span style={hint}>设为桌面角色后显示库存</span>
        )}
        <button type="button" style={{ ...button('danger'), padding: '3px 8px', fontSize: '12px' }} onClick={remove}>
          删除
        </button>
      </div>

      <div style={row}>
        <span style={rowTitle}>单位</span>
        <TextField value={food.unit} maxLength={6} width="60px" onCommit={(unit) => patchFood(() => ({ unit }))} />
        emoji
        <TextField value={food.emoji} maxLength={8} width="60px" onCommit={(emoji) => patchFood(() => ({ emoji }))} />
        <UploadButton text={food.icon && !food.builtinArt ? '换图标' : '上传图标'} style={smallButton} onFile={uploadIcon} />
        {food.builtinArt && <span style={hint}>（现在用内置的{food.builtinArt === 'treat' ? '猫条' : '猫粮'}图）</span>}
      </div>
      <div style={row}>
        <span style={rowTitle}>份量</span>1 {food.unit} 能喂
        <NumberField value={food.servingsPerUnit} min={1} max={99} onCommit={(servingsPerUnit) => patchFood(() => ({ servingsPerUnit }))} />
        次
      </div>
      <div style={{ ...row, alignItems: 'flex-start' }}>
        <span style={{ ...rowTitle, paddingTop: '6px' }}>获得方式</span>
        <div style={{ display: 'grid', gap: '4px' }}>
          {food.earnedBy.map((rule, i) => (
            <span key={i} style={{ ...label, flexWrap: 'wrap' }}>
              <select
                value={rule.trigger}
                onChange={(e) => {
                  // 先同步读出新值：patchFood 的回调排队后才执行，那时受控 select 已被 React 复原
                  const trigger = e.target.value as RewardTrigger;
                  patchFood((f) => ({
                    earnedBy: f.earnedBy.map((r, j) => (j === i ? { ...r, trigger } : r)),
                  }));
                }}
                style={fieldInput}
              >
                {TRIGGERS.map((t) => (
                  <option key={t} value={t}>
                    {TRIGGER_LABELS[t]}
                  </option>
                ))}
              </select>
              得到
              <NumberField
                value={rule.amount}
                min={1}
                max={20}
                onCommit={(amount) =>
                  patchFood((f) => ({ earnedBy: f.earnedBy.map((r, j) => (j === i ? { ...r, amount } : r)) }))
                }
              />
              {food.unit}
              <button
                type="button"
                style={smallButton}
                onClick={() => patchFood((f) => ({ earnedBy: f.earnedBy.filter((_, j) => j !== i) }))}
              >
                删除
              </button>
            </span>
          ))}
          {!food.earnedBy.length && <span style={hint}>还没有获得方式，只能靠旧库存</span>}
          {food.earnedBy.length < MAX_EARN_RULES && (
            <span>
              <button
                type="button"
                style={smallButton}
                onClick={() => patchFood((f) => ({ earnedBy: [...f.earnedBy, { trigger: 'pomodoro', amount: 1 }] }))}
              >
                ＋ 添加获得方式
              </button>
            </span>
          )}
        </div>
      </div>
      <div style={row}>
        <span style={rowTitle}>吃的动作</span>
        <ActionPicker
          figure={fig}
          value={food.eat}
          emptyLabel="没选时用醒着的动作，加上食物图标和咀嚼动效"
          onToggle={(id) => patchFood((f) => ({ eat: toggleId(f.eat, id) }))}
        />
      </div>
      <div style={row}>
        <span style={rowTitle}>吃多久</span>
        <NumberField value={food.eatSeconds} min={1} max={30} onCommit={(eatSeconds) => patchFood(() => ({ eatSeconds }))} />秒
      </div>
      <div style={row}>
        <span style={rowTitle}>吃完的动作</span>
        <ActionPicker
          figure={fig}
          value={food.done}
          emptyLabel="没选时用情境「吃完满足」"
          onToggle={(id) => patchFood((f) => ({ done: toggleId(f.done, id) }))}
        />
      </div>
      <div style={row}>
        <span style={rowTitle}>吃的时候说</span>
        <TextField value={food.toastEat} maxLength={60} width="260px" onCommit={(toastEat) => patchFood(() => ({ toastEat }))} />
      </div>
      <div style={row}>
        <span style={rowTitle}>吃光时说</span>
        <TextField value={food.toastEmpty} maxLength={60} width="260px" onCommit={(toastEmpty) => patchFood(() => ({ toastEmpty }))} />
      </div>
    </div>
  );
};

const FoodsEditor: React.FC<EditorProps> = (props) => {
  const { info, active, edit } = props;
  const foods = info.figure.foods;
  const [inventory, setInventory] = useState<Inventory | null>(null);
  const [newName, setNewName] = useState('');

  // 库存只有正在使用的角色才有（getInventory 返回的是当前角色的）
  useEffect(() => {
    const api = window.figuresAPI;
    if (!active || !api) {
      setInventory(null);
      return;
    }
    let alive = true;
    const load = () =>
      api
        .getInventory()
        .then((inv) => alive && setInventory(inv.figureId === info.id ? inv : null))
        .catch(() => alive && setInventory(null));
    load();
    const timer = window.setInterval(load, 15_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [active, info.id, info.figure]);

  const add = () => {
    const name = newName.trim() || `食物${foods.length + 1}`;
    edit((f) => {
      const id = newItemId(name, 'food', f.foods.map((x) => x.id));
      const food: FigureFood = {
        id,
        name,
        unit: '份',
        emoji: '🍖',
        servingsPerUnit: 1,
        earnedBy: [{ trigger: 'pomodoro', amount: 1 }],
        eat: [],
        eatSeconds: 5,
        done: [],
        toastEat: `好吃！${name}`,
        toastEmpty: `没有${name}啦`,
      };
      return { foods: [...f.foods, food] };
    }, `已添加食物「${name}」`);
    setNewName('');
  };

  return (
    <div style={{ display: 'grid', gap: '12px' }}>
      <p style={{ ...hint, margin: 0 }}>
        完成番茄钟、任务或 Sprint 时，正在使用的角色会得到对应的食物；右键菜单里可以喂它。
      </p>
      {foods.map((food) => (
        <FoodCard key={food.id} {...props} food={food} inventory={inventory} />
      ))}
      {foods.length < MAX_FOODS && (
        <div style={{ ...card, padding: '12px 14px', borderStyle: 'dashed', display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ fontWeight: 600, fontSize: '14px', color: 'var(--tm-text)' }}>＋ 添加食物</span>
          <input
            value={newName}
            maxLength={20}
            placeholder="食物名字，例如 披萨"
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && add()}
            style={fieldInput}
          />
          <button type="button" style={button('primary')} onClick={add}>
            添加
          </button>
        </div>
      )}
    </div>
  );
};

export default FoodsEditor;
