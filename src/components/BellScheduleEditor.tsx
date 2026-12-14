import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Sparkles } from 'lucide-react';
import { BELL_SCHEDULE_PRESETS } from '../constants/hubuPresets';
import type { BellPeriod } from '../types/schedule';
import {
  generateBatchBellSchedule,
  getBreakAfterPeriod,
  getPeriodDuration,
  updateBreakDuration,
  updatePeriodClockTime,
  updatePeriodDuration,
} from '../utils/bellMath';
import { NeumorphicSwitch } from './NeumorphicSwitch';

interface BellScheduleEditorProps {
  bellPresetId: string;
  bellSchedule: BellPeriod[];
  onApplySchedule: (nextSchedule: BellPeriod[], presetId?: string) => void;
  onNotify?: (msg: string) => void;
  defaultExpanded?: boolean;
}

const DURATION_QUICK_PRESETS = [40, 45, 50, 60];

const GROUP_LABELS: Array<{ group: BellPeriod['periodGroup']; title: string }> = [
  { group: 'morning', title: '上午' },
  { group: 'afternoon', title: '下午' },
  { group: 'evening', title: '晚间' },
];

interface NumberDraftInputProps {
  value: number;
  min: number;
  max: number;
  ariaLabel: string;
  onCommit: (val: number) => void;
}

const NumberDraftInput: React.FC<NumberDraftInputProps> = ({
  value,
  min,
  max,
  ariaLabel,
  onCommit,
}) => {
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const handleChange = (raw: string) => {
    setDraft(raw);
    if (raw.trim() === '') return;
    const n = Number(raw);
    if (!Number.isNaN(n) && n >= min && n <= max) {
      onCommit(Math.round(n));
    }
  };

  const handleBlur = () => {
    const n = Number(draft);
    if (Number.isNaN(n) || draft.trim() === '') {
      setDraft(String(value));
      return;
    }
    const clamped = Math.max(min, Math.min(max, Math.round(n)));
    setDraft(String(clamped));
    if (clamped !== value) {
      onCommit(clamped);
    }
  };

  return (
    <input
      type="number"
      min={min}
      max={max}
      aria-label={ariaLabel}
      className="bell-num-input"
      value={draft}
      onChange={(e) => handleChange(e.target.value)}
      onBlur={handleBlur}
    />
  );
};

export const BellScheduleEditor: React.FC<BellScheduleEditorProps> = ({
  bellPresetId,
  bellSchedule,
  onApplySchedule,
  onNotify,
  defaultExpanded = false,
}) => {
  const [showBatch, setShowBatch] = useState(false);
  const [showPeriods, setShowPeriods] = useState(defaultExpanded);
  const [autoCascade, setAutoCascade] = useState(true);

  const firstPeriod = bellSchedule[0];
  const fifthPeriod = bellSchedule[4];
  const ninthPeriod = bellSchedule[8];

  const [batchPeriodMins, setBatchPeriodMins] = useState<number>(() =>
    firstPeriod ? getPeriodDuration(firstPeriod) : 45,
  );
  const [batchShortBreak, setBatchShortBreak] = useState<number>(() =>
    getBreakAfterPeriod(bellSchedule, 1) ?? 10,
  );
  const [batchLongBreak, setBatchLongBreak] = useState<number>(() =>
    getBreakAfterPeriod(bellSchedule, 2) ?? 15,
  );
  const [morningStart, setMorningStart] = useState<string>(firstPeriod?.startTime || '08:00');
  const [afternoonStart, setAfternoonStart] = useState<string>(fifthPeriod?.startTime || '14:00');
  const [eveningStart, setEveningStart] = useState<string>(ninthPeriod?.startTime || '19:00');

  // 切换作息预设时同步刷新批量面板的起始时间与单节时长
  useEffect(() => {
    if (bellPresetId === 'custom') return;
    if (firstPeriod) {
      setBatchPeriodMins(getPeriodDuration(firstPeriod));
      setMorningStart(firstPeriod.startTime);
    }
    if (fifthPeriod) setAfternoonStart(fifthPeriod.startTime);
    if (ninthPeriod) setEveningStart(ninthPeriod.startTime);
    const shortB = getBreakAfterPeriod(bellSchedule, 1);
    const longB = getBreakAfterPeriod(bellSchedule, 2);
    if (shortB !== null) setBatchShortBreak(shortB);
    if (longB !== null) setBatchLongBreak(longB);
  }, [bellPresetId, bellSchedule, fifthPeriod, firstPeriod, ninthPeriod]);

  const handleApplyBatch = () => {
    const next = generateBatchBellSchedule({
      periodMinutes: batchPeriodMins,
      shortBreakMinutes: batchShortBreak,
      longBreakMinutes: batchLongBreak,
      morningStart,
      afternoonStart,
      eveningStart,
    });
    onApplySchedule(next, 'custom');
    onNotify?.(`已按每节 ${batchPeriodMins} 分钟生成全天作息（上午 4 节、下午 4 节、晚间 3 节）`);
  };

  return (
    <div>
      <div className="form-group">
        <label className="form-label">作息预设</label>
        <select
          className="form-select"
          value={bellPresetId}
          onChange={(e) => {
            const found = BELL_SCHEDULE_PRESETS.find((p) => p.id === e.target.value);
            if (found) {
              onApplySchedule(found.periods, found.id);
              onNotify?.(`已切换为：${found.name}`);
            }
          }}
        >
          {BELL_SCHEDULE_PRESETS.map((preset) => (
            <option key={preset.id} value={preset.id}>
              {preset.name}
            </option>
          ))}
          {bellPresetId === 'custom' && <option value="custom">自定义作息与课时长度</option>}
        </select>
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
        <button
          type="button"
          className={`btn btn-sm ${showBatch ? 'btn-primary' : 'btn-soft'}`}
          onClick={() => setShowBatch((v) => !v)}
        >
          <Sparkles size={13} /> 批量设定课时长度
          {showBatch ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
        </button>
        <button
          type="button"
          className={`btn btn-sm ${showPeriods ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setShowPeriods((v) => !v)}
        >
          逐节时长与课间
          {showPeriods ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
        </button>
      </div>

      {showBatch && (
        <div className="bell-batch-box">
          <div className="form-group" style={{ marginBottom: 10 }}>
            <div className="bell-batch-head">
              <label className="form-label" style={{ marginBottom: 0 }}>
                单节课时
              </label>
              <div className="bell-stepper">
                <button
                  type="button"
                  className="bell-step-btn"
                  onClick={() => setBatchPeriodMins((v) => Math.max(5, v - 5))}
                >
                  -5
                </button>
                <NumberDraftInput
                  value={batchPeriodMins}
                  min={5}
                  max={240}
                  ariaLabel="单节课时分钟"
                  onCommit={setBatchPeriodMins}
                />
                <span className="bell-unit">分</span>
                <button
                  type="button"
                  className="bell-step-btn"
                  onClick={() => setBatchPeriodMins((v) => Math.min(240, v + 5))}
                >
                  +5
                </button>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 7 }}>
              {DURATION_QUICK_PRESETS.map((m) => (
                <button
                  key={m}
                  type="button"
                  className={`btn btn-sm ${batchPeriodMins === m ? 'btn-primary' : 'btn-outline'}`}
                  onClick={() => setBatchPeriodMins(m)}
                >
                  {m} 分钟
                </button>
              ))}
            </div>
          </div>

          <div className="form-row-2" style={{ marginBottom: 10 }}>
            <div>
              <label className="form-label">常规课间（分）</label>
              <NumberDraftInput
                value={batchShortBreak}
                min={0}
                max={180}
                ariaLabel="常规课间分钟"
                onCommit={setBatchShortBreak}
              />
            </div>
            <div>
              <label className="form-label">大课间 2/6 节后（分）</label>
              <NumberDraftInput
                value={batchLongBreak}
                min={0}
                max={180}
                ariaLabel="大课间分钟"
                onCommit={setBatchLongBreak}
              />
            </div>
          </div>

          <div className="bell-start-grid" style={{ marginBottom: 10 }}>
            <div>
              <label className="form-label">上午首节</label>
              <input
                type="time"
                className="form-input"
                value={morningStart}
                onChange={(e) => setMorningStart(e.target.value)}
              />
            </div>
            <div>
              <label className="form-label">下午首节</label>
              <input
                type="time"
                className="form-input"
                value={afternoonStart}
                onChange={(e) => setAfternoonStart(e.target.value)}
              />
            </div>
            <div>
              <label className="form-label">晚间首节</label>
              <input
                type="time"
                className="form-input"
                value={eveningStart}
                onChange={(e) => setEveningStart(e.target.value)}
              />
            </div>
          </div>

          <button
            type="button"
            className="btn btn-primary btn-sm"
            style={{ width: '100%' }}
            onClick={handleApplyBatch}
          >
            一键应用全天作息
          </button>
        </div>
      )}

      {showPeriods && (
        <div>
          <label className="neu-switch-row" style={{ marginBottom: 6 }}>
            <span>修改时自动顺延同段后续节次</span>
            <NeumorphicSwitch
              size="sm"
              checked={autoCascade}
              onChange={setAutoCascade}
            />
          </label>

          <div className="bell-groups-wrap">
            {GROUP_LABELS.map(({ group, title }) => {
              const items = bellSchedule.filter((b) => b.periodGroup === group);
              if (items.length === 0) return null;
              const first = items[0].section;
              const last = items[items.length - 1].section;
              return (
                <div key={group} className="bell-group-block">
                  <div className="bell-group-title">
                    {title}（第 {first}-{last} 节）
                  </div>
                  {items.map((bell) => {
                    const dur = getPeriodDuration(bell);
                    const breakAfter = getBreakAfterPeriod(bellSchedule, bell.section);
                    return (
                      <React.Fragment key={bell.section}>
                        <div className="bell-period-row">
                          <span className="bell-sec-label">第{bell.section}节</span>
                          <div className="bell-time-pair">
                            <input
                              type="time"
                              aria-label={`第${bell.section}节开始时间`}
                              className="bell-time-input"
                              value={bell.startTime}
                              onChange={(e) =>
                                onApplySchedule(
                                  updatePeriodClockTime(
                                    bellSchedule,
                                    bell.section,
                                    'startTime',
                                    e.target.value,
                                    autoCascade,
                                  ),
                                  'custom',
                                )
                              }
                            />
                            <span className="bell-time-dash">-</span>
                            <input
                              type="time"
                              aria-label={`第${bell.section}节结束时间`}
                              className="bell-time-input"
                              value={bell.endTime}
                              onChange={(e) =>
                                onApplySchedule(
                                  updatePeriodClockTime(
                                    bellSchedule,
                                    bell.section,
                                    'endTime',
                                    e.target.value,
                                    autoCascade,
                                  ),
                                  'custom',
                                )
                              }
                            />
                          </div>
                          <div className="bell-stepper">
                            <button
                              type="button"
                              className="bell-step-btn"
                              aria-label={`减少第${bell.section}节课时`}
                              onClick={() =>
                                onApplySchedule(
                                  updatePeriodDuration(
                                    bellSchedule,
                                    bell.section,
                                    Math.max(5, dur - 5),
                                    autoCascade,
                                  ),
                                  'custom',
                                )
                              }
                            >
                              -5
                            </button>
                            <NumberDraftInput
                              value={dur}
                              min={5}
                              max={240}
                              ariaLabel={`第${bell.section}节课时`}
                              onCommit={(val) =>
                                onApplySchedule(
                                  updatePeriodDuration(bellSchedule, bell.section, val, autoCascade),
                                  'custom',
                                )
                              }
                            />
                            <span className="bell-unit">分</span>
                            <button
                              type="button"
                              className="bell-step-btn"
                              aria-label={`增加第${bell.section}节课时`}
                              onClick={() =>
                                onApplySchedule(
                                  updatePeriodDuration(
                                    bellSchedule,
                                    bell.section,
                                    Math.min(240, dur + 5),
                                    autoCascade,
                                  ),
                                  'custom',
                                )
                              }
                            >
                              +5
                            </button>
                          </div>
                        </div>

                        {breakAfter !== null && (
                          <div className="bell-break-row">
                            <span className="bell-break-tag">课间</span>
                            <div className="bell-stepper">
                              <button
                                type="button"
                                className="bell-step-btn"
                                aria-label={`减少第${bell.section}节后课间`}
                                onClick={() =>
                                  onApplySchedule(
                                    updateBreakDuration(
                                      bellSchedule,
                                      bell.section,
                                      Math.max(0, breakAfter - 5),
                                      autoCascade,
                                    ),
                                    'custom',
                                  )
                                }
                              >
                                -5
                              </button>
                              <NumberDraftInput
                                value={breakAfter}
                                min={0}
                                max={180}
                                ariaLabel={`第${bell.section}节后课间`}
                                onCommit={(val) =>
                                  onApplySchedule(
                                    updateBreakDuration(
                                      bellSchedule,
                                      bell.section,
                                      val,
                                      autoCascade,
                                    ),
                                    'custom',
                                  )
                                }
                              />
                              <span className="bell-unit">分</span>
                              <button
                                type="button"
                                className="bell-step-btn"
                                aria-label={`增加第${bell.section}节后课间`}
                                onClick={() =>
                                  onApplySchedule(
                                    updateBreakDuration(
                                      bellSchedule,
                                      bell.section,
                                      Math.min(180, breakAfter + 5),
                                      autoCascade,
                                    ),
                                    'custom',
                                  )
                                }
                              >
                                +5
                              </button>
                            </div>
                          </div>
                        )}
                      </React.Fragment>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
