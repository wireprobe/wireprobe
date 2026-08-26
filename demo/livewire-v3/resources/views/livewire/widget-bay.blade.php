<div class="fixture">
    <h2>Widget bay</h2>

    {{-- Livewire is told to keep out of this subtree, which is what a
         third-party widget needs and what makes its writes invisible: the
         page-level handler in the layout selects on `mouseup` and notifies
         nobody. --}}
    <div wire:ignore id="widget-bay-picker">
        <p>widget shows: <strong id="widget-bay-label">nothing</strong></p>
        <ul>
            <li data-widget-option="alpha">Alpha</li>
            <li data-widget-option="beta">Beta</li>
        </ul>
    </div>

    <p>last committed: <strong id="widget-bay-committed">{{ $form['picked'] ?? '—' }}</strong></p>
</div>
