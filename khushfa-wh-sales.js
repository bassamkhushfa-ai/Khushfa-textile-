(() => {
  const KEYS = {
    items: 'khushfa_items_v1',
    wh: 'khushfa_warehouses_v1',
    fx: 'khushfa_fx_new_syp_v1'
  };

  const DEFAULT_WH = [
    { id: 'wh_1', name: 'المستودع 1' },
    { id: 'wh_2', name: 'المستودع 2' },
    { id: 'wh_3', name: 'المستودع 3' }
  ];

  const PLACEHOLDER_IMG =
    'data:image/svg+xml;utf8,' +
    encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="100%" height="100%" fill="#eef2f6"/><text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" fill="#667085" font-size="18">خشفة</text></svg>');

  let warehouses = JSON.parse(localStorage.getItem(KEYS.wh) || 'null') || DEFAULT_WH;
  let items = JSON.parse(localStorage.getItem(KEYS.items) || '[]');
  let fxRate = Number(localStorage.getItem(KEYS.fx) || 0);
  let invoice = [];

  const $ = (id) => document.getElementById(id);

  const saveAll = () => {
    localStorage.setItem(KEYS.wh, JSON.stringify(warehouses));
    localStorage.setItem(KEYS.items, JSON.stringify(items));
    localStorage.setItem(KEYS.fx, String(fxRate || 0));
  };

  const sortAlpha = (arr) =>
    [...arr].sort((a, b) => a.name.trim().localeCompare(b.name.trim(), 'ar', { sensitivity: 'base' }));

  const toNewSyp = (usd) => Math.round((Number(usd) || 0) * (Number(fxRate) || 0));
  const fmtSyp = (val) => `${Number(val || 0).toLocaleString('ar-SY')} ل.س`;
  const whName = (id) => (warehouses.find((w) => w.id === id) || {}).name || 'غير محدد';

  function renderWarehouseSelects() {
    const curFilter = $('khWhFilter').value || 'ALL';
    $('khWhFilter').innerHTML =
      `<option value="ALL">كل المستودعات</option>` +
      warehouses.map((w) => `<option value="${w.id}">${w.name}</option>`).join('');
    $('khWhFilter').value = curFilter;

    const curForm = $('khWarehouse').value || warehouses[0].id;
    $('khWarehouse').innerHTML = warehouses.map((w) => `<option value="${w.id}">${w.name}</option>`).join('');
    $('khWarehouse').value = curForm;
  }

  function getFilteredSortedItems() {
    const whId = $('khWhFilter').value;
    const q = ($('khSearch').value || '').trim().toLowerCase();
    return sortAlpha(
      items.filter((it) => {
        const matchWh = whId === 'ALL' || it.warehouseId === whId;
        const matchQ = !q || it.name.toLowerCase().includes(q);
        return matchWh && matchQ;
      })
    );
  }

  function render() {
    $('khFxRate').value = fxRate || '';
    const list = getFilteredSortedItems();

    $('khWarehouseList').innerHTML = list.map((it) => `
      <div class="kh-card">
        <img class="kh-thumb" src="${it.image || PLACEHOLDER_IMG}" alt="${it.name}" loading="lazy" onerror="this.src='${PLACEHOLDER_IMG}'">
        <div class="kh-body">
          <strong>${it.name}</strong>
          <small>${whName(it.warehouseId)} — الكمية: ${it.stock}</small>
          <div class="kh-price">بيع: ${fmtSyp(toNewSyp(it.priceUsd))}</div>
          <div class="kh-actions">
            <button type="button" onclick="khEditItem('${it.id}')">تعديل</button>
            <button type="button" onclick="khDeleteItem('${it.id}')">حذف</button>
          </div>
        </div>
      </div>
    `).join('') || '<p>لا توجد مواد.</p>';

    $('khSalesList').innerHTML = list.map((it) => `
      <div class="kh-card">
        <img class="kh-thumb" src="${it.image || PLACEHOLDER_IMG}" alt="${it.name}" loading="lazy" onerror="this.src='${PLACEHOLDER_IMG}'">
        <div class="kh-body">
          <strong>${it.name}</strong>
          <small>${whName(it.warehouseId)} (متوفر: ${it.stock})</small>
          <div class="kh-price">${fmtSyp(toNewSyp(it.priceUsd))}</div>
          <button type="button" ${it.stock <= 0 ? 'disabled' : ''} onclick="khAddToInvoice('${it.id}')">إضافة للفاتورة</button>
        </div>
      </div>
    `).join('') || '<p>لا توجد مواد للبيع.</p>';

    renderInvoice();
  }

  function renderInvoice() {
    $('khInvoiceItems').innerHTML = invoice.map((row, idx) => `
      <div>${row.name} × ${row.qty} = <strong>${fmtSyp(row.totalSyp)}</strong>
        <button type="button" onclick="khRemoveRow(${idx})">×</button>
      </div>
    `).join('') || '<small>الفاتورة فارغة</small>';

    const total = invoice.reduce((s, r) => s + r.totalSyp, 0);
    $('khInvoiceTotal').textContent = fmtSyp(total);
  }

  $('khItemForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const editId = $('khEditId').value;
    const payload = {
      id: editId || 'it_' + Date.now(),
      name: $('khName').value.trim(),
      warehouseId: $('khWarehouse').value,
      costUsd: Number($('khCostUsd').value) || 0,
      priceUsd: Number($('khPriceUsd').value) || 0,
      stock: Number($('khStock').value) || 0,
      image: $('khImage').value.trim()
    };

    if (editId) {
      items = items.map((x) => (x.id === editId ? payload : x));
    } else {
      items.push(payload);
    }
    saveAll();
    e.target.reset();
    $('khEditId').value = '';
    render();
  });

  $('khRenameWhBtn').addEventListener('click', () => {
    warehouses = warehouses.map((w) => {
      const next = prompt(`اسم ${w.name}:`, w.name);
      return { ...w, name: (next && next.trim()) || w.name };
    });
    saveAll();
    renderWarehouseSelects();
    render();
  });

  $('khFxRate').addEventListener('input', (e) => {
    fxRate = Number(e.target.value) || 0;
    saveAll();
    render();
  });

  $('khWhFilter').addEventListener('change', render);
  $('khSearch').addEventListener('input', render);
  $('khClearInvoice').addEventListener('click', () => { invoice = []; renderInvoice(); });

  window.khEditItem = (id) => {
    const it = items.find((x) => x.id === id);
    if (!it) return;
    $('khEditId').value = it.id;
    $('khName').value = it.name;
    $('khWarehouse').value = it.warehouseId;
    $('khCostUsd').value = it.costUsd;
    $('khPriceUsd').value = it.priceUsd;
    $('khStock').value = it.stock;
    $('khImage').value = it.image || '';
  };

  window.khDeleteItem = (id) => {
    items = items.filter((x) => x.id !== id);
    saveAll();
    render();
  };

  window.khAddToInvoice = (id) => {
    const it = items.find((x) => x.id === id);
    if (!it || it.stock <= 0) return;
    const unitSyp = toNewSyp(it.priceUsd);
    const existing = invoice.find((r) => r.id === id);
    if (existing) {
      existing.qty += 1;
      existing.totalSyp = existing.qty * unitSyp;
    } else {
      invoice.push({ id: it.id, name: it.name, qty: 1, totalSyp: unitSyp });
    }
    renderInvoice();
  };

  window.khRemoveRow = (idx) => {
    invoice.splice(idx, 1);
    renderInvoice();
  };

  renderWarehouseSelects();
  render();
})();
