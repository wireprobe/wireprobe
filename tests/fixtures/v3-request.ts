export const outgoingComponent = {
  snapshot: JSON.stringify({ memo: { id: 'c1', name: 'counter' }, data: { count: 1, note: 'sent' } }),
  updates: { count: 2 },
  calls: [{ method: 'increment', params: [2] }],
};

export const outgoingBody = JSON.stringify({
  _token: 'csrf-body-value',
  components: [outgoingComponent],
});

export const htmlEffect = `<div>${'rendered'.repeat(300)}</div>`;

export const responseJson = {
  components: [
    {
      snapshot: JSON.stringify({ memo: { id: 'c1', name: 'counter' }, data: { count: 3, note: 'returned' } }),
      effects: { html: htmlEffect, dispatches: [{ name: 'done', params: { n: 1 } }] },
    },
  ],
};

export const responseBody = JSON.stringify(responseJson);
