/**
 * A submission's status, picked from the statuses the tracker knows. A status
 * typed by hand before the tracker stays selected, as it was typed.
 */
import React from 'react';
import Select from './Select.jsx';
import { SUBMISSION_STATUSES, isKnownStatus, statusLabel } from '../utils/submissionTracker.js';


const SubmissionStatusSelect = ({ value, onChange, className, 'aria-label': label }) => (
  <Select className={className} value={value} aria-label={label} onChange={(e) => onChange(e.target.value)}>
    {!value.trim() && <option value={value}>{statusLabel('')}</option>}
    {value.trim() && !isKnownStatus(value) && <option value={value}>{value}</option>}
    {SUBMISSION_STATUSES.map((status) => <option key={status} value={status}>{statusLabel(status)}</option>)}
  </Select>
);

export default SubmissionStatusSelect;
