import { describe, it } from 'node:test';
import { expect } from 'expect';
import { headingCaseClass } from './navigatorHeadingCase.js';
import { INDUSTRY_STANDARD_TEMPLATE } from '../stores/industryStandardTemplate.js';
import { STAGE_PLAY_TEMPLATE } from '../stores/templates/stagePlayTemplate.js';

describe('navigator heading case follows the template', () => {
  it('capitalises when the Scene Heading rule does', () => {
    expect(headingCaseClass(INDUSTRY_STANDARD_TEMPLATE.rules.sceneHeading.textTransform)).toBe(' nav-heading-upper');
    expect(headingCaseClass(STAGE_PLAY_TEMPLATE.rules.sceneHeading.textTransform)).toBe(' nav-heading-upper');
  });

  it('leaves headings as typed when the rule does', () => {
    expect(headingCaseClass('none')).toBe('');
  });

  it('lower-cases when the rule does', () => {
    expect(headingCaseClass('lowercase')).toBe(' nav-heading-lower');
  });

  it('adds no case of its own when there is no rule', () => {
    expect(headingCaseClass(undefined)).toBe('');
  });
});
