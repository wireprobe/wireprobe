export const v4OutgoingBody = JSON.stringify({
  _token: 'csrf-body-value',
  components: [
    {
      snapshot: JSON.stringify({
        data: { count: 1 },
        memo: { id: 'c1', name: 'counter' },
        checksum: 'x',
      }),
      updates: { count: 2 },
      calls: [{ method: 'increment', params: [2], metadata: {} }],
    },
  ],
});

export const v4HtmlEffect = '<div>large returned markup</div>';

export const v4ResponseJson = {
  components: [
    {
      snapshot: JSON.stringify({
        data: { count: 3 },
        memo: { id: 'c1', name: 'counter' },
        checksum: 'y',
      }),
      effects: { html: v4HtmlEffect, dispatches: [] },
    },
  ],
};

export const v4ResponseBody = JSON.stringify(v4ResponseJson);
