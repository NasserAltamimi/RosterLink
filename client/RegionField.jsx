import { useState } from 'react';
import { playRegions } from '../shared/game-form.js';
import { Field } from './components.jsx';
import { t } from './i18n.js';

export default function RegionField({ label, value, onChange, required, disabled, maxLength = 100, error }) {
  const [custom, setCustom] = useState(Boolean(value && !playRegions.includes(value)));
  const selected = custom || (value && !playRegions.includes(value)) ? 'Other' : value;
  return <div>
    <Field as="select" label={label} required={required} disabled={disabled} value={selected} error={error} onChange={event => {
      const region = event.target.value;
      setCustom(region === 'Other');
      onChange(region === 'Other' ? '' : region);
    }}>
      <option value="">{t('Select play region')}</option>
      {playRegions.map(region => <option key={region} value={region}>{t(region)}</option>)}
    </Field>
    {selected === 'Other' && <Field label={t('Custom play region')} required={required} disabled={disabled} maxLength={maxLength} value={value} onChange={event => onChange(event.target.value)} />}
  </div>;
}
