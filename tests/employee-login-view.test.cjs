'use strict';
const assert = require('node:assert/strict');
const { createEmployeeLoginView } = require('../js/employee-login-view');

function element(value) {
  const handlers = {};
  return {
    value: value || '', textContent: '', hidden: false, disabled: false,
    attributes: {}, handlers,
    addEventListener(name, fn) { handlers[name] = fn; },
    setAttribute(name, val) { this.attributes[name] = val; },
    removeAttribute(name) { delete this.attributes[name]; }
  };
}
const selectors = [
  '[data-auth-form]','[data-auth-email]','[data-auth-password]',
  '[data-auth-message]','[data-auth-status]','[data-auth-mode="sign-in"]',
  '[data-auth-mode="create"]','[data-auth-mode="manager-create"]','[data-auth-submit]','[data-auth-resend]',
  '[data-auth-refresh]','[data-auth-sign-out]','[data-auth-busy]','[data-auth-reset-password]'
];
const elements = Object.fromEntries(selectors.map((s,i)=>[s,element(i===1?' staff@example.com ':i===2?'secret':'')]));
const root = { querySelector: selector => elements[selector] || null };
(async()=>{
  let invitation = false;
  const view = createEmployeeLoginView({root,hasInvitation:()=>invitation});
  assert.equal(view.hasInvitation(),false);
  assert.deepEqual(view.readCredentials(),{email:'staff@example.com',password:'secret'});
  assert.equal(elements['[data-auth-mode="create"]'].hidden,true);
  assert.equal(elements['[data-auth-mode="manager-create"]'].hidden,false);
  view.setMode('manager-create');
  assert.equal(elements['[data-auth-submit]'].textContent,'إنشاء حساب المدير');
  invitation = true;
  view.setMode('create');
  assert.equal(elements['[data-auth-submit]'].textContent,'إنشاء حساب الموظف');
  view.render({status:'email-unverified',message:'أكد بريدك',canResend:true,canRefresh:true,canSignOut:true,mode:'sign-in',role:'employee'});
  assert.equal(elements['[data-auth-message]'].textContent,'أكد بريدك');
  assert.equal(elements['[data-auth-status]'].attributes['data-role'],'employee');
  assert.equal(elements['[data-auth-resend]'].hidden,false);
  view.setBusy(true);
  assert.equal(elements['[data-auth-submit]'].disabled,true);
  assert.equal(elements['[data-auth-busy]'].hidden,false);
  const calls=[];
  view.bind({
    submit:()=>calls.push('submit'),setMode:x=>calls.push(x),
    resend:()=>calls.push('resend'),resetPassword:()=>calls.push('resetPassword'),refresh:()=>calls.push('refresh'),signOut:()=>calls.push('signOut')
  });
  const event={preventDefault(){calls.push('preventDefault');}};
  elements['[data-auth-form]'].handlers.submit(event);
  elements['[data-auth-mode="sign-in"]'].handlers.click();
  elements['[data-auth-mode="create"]'].handlers.click();
  invitation = false;
  elements['[data-auth-mode="manager-create"]'].handlers.click();
  elements['[data-auth-resend]'].handlers.click();
  elements['[data-auth-reset-password]'].handlers.click();
  elements['[data-auth-refresh]'].handlers.click();
  elements['[data-auth-sign-out]'].handlers.click();
  assert.deepEqual(calls,['preventDefault','submit','sign-in','create','manager-create','resend','resetPassword','refresh','signOut']);
  assert.throws(()=>createEmployeeLoginView({root:{querySelector:()=>null}}),/Missing employee auth view element/);
  console.log('employee login view tests passed');
})().catch(error=>{console.error(error);process.exitCode=1;});
