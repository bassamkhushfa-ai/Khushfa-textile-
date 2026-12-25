'use strict';

/* Arabic auth-first screen controller.
 * Receives an already composed employee browser runtime; it never initializes
 * Firebase or loads accounting scripts itself.
 */
function createEmployeeAuthShell(options) {
  options = options || {};
  const runtime = options.runtime;
  const view = options.view;
  if (!runtime || !view) throw new TypeError('runtime and view adapters are required');
  for (const name of ['start','signIn','createEmployeeAccount','createManagerAccount','resetPassword','resendVerification','refreshVerification','signOut']) {
    if (typeof runtime[name] !== 'function') throw new TypeError('runtime.' + name + ' is required');
  }
  for (const name of ['render','readCredentials','setBusy','setMode','hasInvitation']) {
    if (typeof view[name] !== 'function') throw new TypeError('view.' + name + ' is required');
  }
  let mode = 'sign-in';
  let busy = false;
  const messages = {
    'idle':'أدخل بيانات الدخول للمتابعة.',
    'waiting-auth':'جارٍ التحقق من حالة الحساب…',
    'signing-in':'جارٍ تسجيل الدخول…',
    'checking-email':'جارٍ التحقق من البريد الإلكتروني…',
    'email-unverified':'يرجى تأكيد بريدك الإلكتروني، ثم اضغط «تحقق مجدداً».',
    'verification-sent':'أرسلنا رسالة تحقق إلى بريدك الإلكتروني.',
    'password-reset-sent':'أرسلنا رابط إعادة تعيين كلمة المرور إلى بريدك الإلكتروني إذا كان مسجلاً.',
    'checking-membership':'جارٍ التحقق من عضوية متجر خشفة…',
    'accepting-invitation':'جارٍ قبول دعوة الموظف…',
    'store-id-required':'لم نعثر على متجر مرتبط بهذا الحساب.',
    'access-denied':'لا توجد عضوية نشطة تسمح بالدخول.',
    'ready':'تم التحقق من الحساب والعضوية.',
    'signed-out':'تم تسجيل الخروج.',
    'creating-employee-account':'جارٍ إنشاء حساب الموظف…',
    'creating-manager-account':'جارٍ إنشاء حساب المدير…',
    'error':'تعذر إكمال العملية. تحقق من البيانات وحاول مجدداً.',
    'stopped':'تم إيقاف الجلسة.'
  };
  function errorMessage(error) {
    const code = String(error || '').toLowerCase();
    if (code.includes('permission-denied')) return 'تم تسجيل الدخول، لكن قواعد قاعدة البيانات تمنع الوصول إلى سجل المتجر. يلزم إعداد صلاحيات التوافق قبل المتابعة.';
    if (code.includes('auth/invalid-credential') || code.includes('auth/wrong-password') || code.includes('auth/user-not-found')) return 'بيانات تسجيل الدخول غير صحيحة. تحقق من البريد وكلمة المرور.';
    if (code.includes('auth/too-many-requests')) return 'تم إيقاف محاولات الدخول مؤقتاً لكثرة المحاولات. حاول لاحقاً.';
    if (code.includes('auth/network-request-failed') || code.includes('unavailable')) return 'تعذر الاتصال بخدمة الدخول أو قاعدة البيانات. تحقق من الإنترنت وحاول مجدداً.';
    if (code && code !== 'error') return 'تفاصيل الخطأ من النظام: ' + code.slice(0, 180);
    return messages.error;
  }
  function render(state) {
    const status = state && (state.state || state.status) || 'idle';
    view.render({
      status,
      message: status === 'error' ? errorMessage(state && state.error) : (messages[status] || (state && state.error) || 'حدث خطأ غير متوقع.'),
      role: state && state.session && state.session.role || null,
      canResend: status === 'email-unverified' || status === 'verification-sent',
      canRefresh: status === 'email-unverified' || status === 'verification-sent',
      canSignOut: !!(state && state.uid),
      mode,
      busy
    });
  }
  async function run(action) {
    if (busy) return;
    busy = true; view.setBusy(true);
    try { await action(); }
    catch (error) { render({state:'error',error:error && (error.code || error.message)}); }
    finally { busy = false; view.setBusy(false); }
  }
  async function start() {
    render({state:'waiting-auth'});
    await runtime.start();
  }
  function resetPassword() {
    const credentials = view.readCredentials();
    return run(() => runtime.resetPassword(credentials.email));
  }
  function submit() {
    const credentials = view.readCredentials();
    return run(() => mode === 'create'
      ? runtime.createEmployeeAccount(credentials.email, credentials.password)
      : mode === 'manager-create'
        ? runtime.createManagerAccount(credentials.email, credentials.password)
        : runtime.signIn(credentials.email, credentials.password));
  }
  function setMode(next) {
    if (next !== 'sign-in' && next !== 'create' && next !== 'manager-create') throw new Error('INVALID_AUTH_MODE');
    if (next === 'create' && !view.hasInvitation()) throw new Error('VALID_EMPLOYEE_INVITATION_REQUIRED');
    if (next === 'manager-create' && view.hasInvitation()) throw new Error('MANAGER_SETUP_NOT_AVAILABLE_FROM_EMPLOYEE_INVITATION');
    mode = next; view.setMode(mode); render({state:'idle'});
  }
  return Object.freeze({
    start,submit,
    handleState: state => render(state),
    setMode,
    resend:()=>run(()=>runtime.resendVerification()),
    resetPassword,
    refresh:()=>run(()=>runtime.refreshVerification()),
    signOut:()=>run(()=>runtime.signOut()),
    status:()=>Object.freeze({mode,busy})
  });
}
module.exports = { createEmployeeAuthShell };
