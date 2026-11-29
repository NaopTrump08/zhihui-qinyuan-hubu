import React from 'react';

interface NeumorphicSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  size?: 'md' | 'sm';
  ariaLabel?: string;
}

/**
 * 主题自适应新拟态物理开关（Neumorphic Switch）：
 * 凹槽轨道 + 凸起珠光球体 + 微光指示点，随浅色主题 / 深邃极夜自动融合光影与色调。
 */
export const NeumorphicSwitch: React.FC<NeumorphicSwitchProps> = ({
  checked,
  onChange,
  disabled = false,
  size = 'md',
  ariaLabel,
}) => {
  return (
    <span
      className={`neu-switch ${size === 'sm' ? 'neu-switch-sm' : ''} ${
        disabled ? 'is-disabled' : ''
      }`}
    >
      <input
        type="checkbox"
        role="switch"
        aria-label={ariaLabel}
        aria-checked={checked}
        className="neu-switch-input"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="neu-switch-track" aria-hidden="true">
        <span className="neu-switch-thumb" />
      </span>
    </span>
  );
};
