'use client';

import React, { Profiler, useEffect, useRef, useState } from 'react';
import { Input, Select, Slider } from 'antd';
import { SearchOutlined, ReloadOutlined } from '@ant-design/icons';
import { useBookStore } from '@/context/BookStoreContext';
import { GENRE_LIST } from '@/data/initialBooks';
import { DEFAULT_FILTER_STATE } from '@/types';
import type { FilterState, Book } from '@/types';
import { homepageProfilerCallback } from '@/utils/devDebug';

interface FilterBarProps {
  initialView?: {
    filters: FilterState;
    books: Book[];
    total: number;
  };
}

const FilterBarInner: React.FC<FilterBarProps> = ({ initialView }) => {
  const { filters, setFilters, catalogPageBooks, catalogTotal } = useBookStore();
  const visibleFilters = initialView?.filters ?? filters;
  const visibleBooks = initialView?.books ?? catalogPageBooks;
  const visibleTotal = initialView?.total ?? catalogTotal;
  const [searchValue, setSearchValue] = useState(visibleFilters.searchQuery);
  const [priceDraft, setPriceDraft] = useState(visibleFilters.maxPrice);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setSearchValue(visibleFilters.searchQuery);
    if (searchTimer.current !== null) {
      clearTimeout(searchTimer.current);
      searchTimer.current = null;
    }
  }, [visibleFilters.searchQuery]);

  useEffect(() => {
    setPriceDraft(visibleFilters.maxPrice);
  }, [visibleFilters.maxPrice]);

  useEffect(
    () => () => {
      if (searchTimer.current !== null) clearTimeout(searchTimer.current);
    },
    []
  );

  const handleSearchChange = (value: string) => {
    setSearchValue(value);
    if (searchTimer.current !== null) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => {
      searchTimer.current = null;
      setFilters((prev) =>
        prev.searchQuery === value ? prev : { ...prev, searchQuery: value }
      );
    }, 300);
  };

  const clearSearch = () => {
    if (searchTimer.current !== null) {
      clearTimeout(searchTimer.current);
      searchTimer.current = null;
    }
    setSearchValue('');
    setFilters((prev) => ({ ...prev, searchQuery: '' }));
  };

  const handleReset = () => {
    if (searchTimer.current !== null) {
      clearTimeout(searchTimer.current);
      searchTimer.current = null;
    }
    setSearchValue('');
    setPriceDraft(DEFAULT_FILTER_STATE.maxPrice);
    setFilters(DEFAULT_FILTER_STATE);
  };

  return (
    <Profiler id="FilterBar" onRender={homepageProfilerCallback}>
      <div className="filter-bar">
      {/* Filters row */}
      <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'flex-end' }}>
        {/* Search */}
        <div style={{ flex: '2 1 220px' }}>
          <label className="filter-bar__label">
            Search
          </label>
          <Input
            prefix={<SearchOutlined style={{ color: '#C9C0B0' }} />}
            placeholder="Title or author…"
            allowClear
            value={searchValue}
            onChange={(e) => handleSearchChange(e.target.value)}
            style={{ borderRadius: '6px', height: '40px' }}
          />
        </div>

        {/* Genre */}
        <div style={{ flex: '1 1 160px' }}>
          <label className="filter-bar__label">
            Genre
          </label>
          <Select
            value={visibleFilters.selectedGenre}
            onChange={(value) => setFilters((prev) => ({ ...prev, selectedGenre: value }))}
            style={{ width: '100%' }}
            size="middle"
            options={GENRE_LIST.map((genre) => ({ value: genre, label: genre }))}
          />
        </div>

        {/* Price */}
        <div style={{ flex: '1 1 160px' }}>
          <div className="filter-bar__price-heading">
            <label className="filter-bar__label">
              Max Price
            </label>
            <span className="filter-bar__price-value">
              Rs. {priceDraft.toLocaleString('en-IN')}
            </span>
          </div>
          <Slider
            min={0} max={DEFAULT_FILTER_STATE.maxPrice} step={100}
            value={priceDraft}
            onChange={setPriceDraft}
            onChangeComplete={(value) =>
              setFilters((prev) =>
                prev.maxPrice === value ? prev : { ...prev, maxPrice: value }
              )
            }
            tooltip={{
              formatter: (val) => (val == null ? '' : `Rs. ${val.toLocaleString('en-IN')}`),
            }}
            style={{ margin: '8px 0 0' }}
          />
        </div>

        {/* Minimum rating */}
        <div style={{ flex: '1 1 150px' }}>
          <label className="filter-bar__label">
            Minimum Rating
          </label>
          <Select
            value={visibleFilters.minRating}
            onChange={(value) => setFilters((prev) => ({ ...prev, minRating: value }))}
            style={{ width: '100%' }}
            size="middle"
            options={[
              { value: 0, label: 'Any rating' },
              { value: 3, label: '3+ stars' },
              { value: 4, label: '4+ stars' },
              { value: 5, label: '5 stars' },
            ]}
          />
        </div>

        {/* Sort */}
        <div style={{ flex: '1 1 150px' }}>
          <label className="filter-bar__label">
            Sort By
          </label>
          <Select
            value={visibleFilters.sortBy}
            onChange={(value) => setFilters((prev) => ({ ...prev, sortBy: value }))}
            style={{ width: '100%' }}
            size="middle"
            options={[
              { value: 'none', label: 'Featured' },
              { value: 'price-asc', label: 'Price: Low → High' },
              { value: 'price-desc', label: 'Price: High → Low' },
              { value: 'rating-desc', label: 'Top Rated' },
              { value: 'newest', label: 'Newest Arrivals' },
            ]}
          />
        </div>

        {/* Reset */}
        <div style={{ flex: '0 0 auto', paddingTop: '22px' }}>
          <button
            onClick={handleReset}
            className="filter-bar__reset"
          >
            <ReloadOutlined style={{ fontSize: '12px' }} /> Reset All
          </button>
        </div>
      </div>

      {/* Stats bar */}
      <div className="filter-bar__stats">
        <span className="filter-bar__summary">
          Showing <strong>{visibleBooks.length}</strong> of {visibleTotal} titles
        </span>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {visibleFilters.selectedGenre !== 'All' && (
            <button
              type="button"
              aria-label="Clear genre filter"
              className="filter-bar__chip filter-bar__chip--standard"
              onClick={() => setFilters((p) => ({ ...p, selectedGenre: 'All' }))}
            >
              {visibleFilters.selectedGenre} ×
            </button>
          )}
          {visibleFilters.maxPrice < DEFAULT_FILTER_STATE.maxPrice && (
            <button
              type="button"
              aria-label="Clear maximum price filter"
              className="filter-bar__chip filter-bar__chip--standard"
              onClick={() =>
                setFilters((p) => ({ ...p, maxPrice: DEFAULT_FILTER_STATE.maxPrice }))
              }
            >
              Up to Rs. {visibleFilters.maxPrice.toLocaleString('en-IN')} ×
            </button>
          )}
          {visibleFilters.minRating > 0 && (
            <button
              type="button"
              aria-label="Clear minimum rating filter"
              className="filter-bar__chip filter-bar__chip--standard"
              onClick={() => setFilters((p) => ({ ...p, minRating: 0 }))}
            >
              {visibleFilters.minRating}+ stars ×
            </button>
          )}
          {visibleFilters.searchQuery && (
            <button
              type="button"
              aria-label="Clear search filter"
              className="filter-bar__chip filter-bar__chip--search"
              onClick={clearSearch}
            >
              “{visibleFilters.searchQuery}” ×
            </button>
          )}
        </div>
      </div>
      </div>
    </Profiler>
  );
};

export const FilterBar = React.memo(FilterBarInner);
