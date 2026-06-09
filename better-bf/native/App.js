import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import {
  BookOpen,
  CalendarDays,
  Check,
  ChevronRight,
  Circle,
  CircleCheck,
  ClipboardList,
  Gift,
  Heart,
  Home,
  Lightbulb,
  Plus,
  RefreshCw,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Star,
  Trash2,
  UserRound,
  X,
} from 'lucide-react-native';

import { C, THEMES } from '../src/theme.js';
import { DEFAULT_STATE } from '../src/storage.js';
import { ideasFor } from '../src/data/ideas.js';
import { generateSchedule, defaultChecklist } from '../src/lib/schedule.js';
import { rankIdeas } from '../src/lib/scoring.js';
import { fmtDate, parseDate, dateKey } from '../src/lib/dates.js';
import { computePoints, computeStreakWeeks, getLevel } from '../src/lib/streaks.js';
import { BUDGETS } from '../src/lib/budget.js';
import { SMALL_CADENCES } from '../src/lib/cadence.js';

const STORAGE_KEY = 'bbf:native:state:v1';

const LOVE_LANGUAGES = [
  'Acts of service',
  'Quality time',
  'Words of affirmation',
  'Physical touch',
  'Gifts',
];

const QUICK_PREFS = {
  Food: ['Coffee', 'Sushi', 'Thai', 'Italian', 'Ramen', 'Tacos', 'Chocolate', 'Wine'],
  Activities: ['Walks', 'Museums', 'Live music', 'Pottery', 'Picnics', 'Bookstores', 'Comedy shows', 'Hiking'],
  Places: ['Beach', 'Botanical gardens', 'Farmer\'s markets', 'Rooftop bar', 'Parks', 'Cozy cafes'],
  Gifts: ['Flowers', 'Books', 'Candles', 'Jewelry', 'Skincare', 'Stationery', 'Art prints'],
  Vibes: ['Cozy', 'Romantic', 'Playful', 'Slow mornings', 'Adventurous', 'Quiet nights in'],
};

const TABS = [
  { id: 'today', label: 'Today', icon: Home },
  { id: 'plan', label: 'Plan', icon: CalendarDays },
  { id: 'ideas', label: 'Ideas', icon: Lightbulb },
  { id: 'profile', label: 'Profile', icon: UserRound },
  { id: 'more', label: 'More', icon: Settings },
];

function freshState() {
  return JSON.parse(JSON.stringify(DEFAULT_STATE));
}

function migrateState(raw) {
  const base = freshState();
  if (!raw) return base;
  return {
    ...base,
    ...raw,
    profile: {
      ...base.profile,
      ...(raw.profile || {}),
      categories: {
        ...base.profile.categories,
        ...(raw.profile?.categories || {}),
      },
    },
    settings: {
      ...base.settings,
      ...(raw.settings || {}),
      notifications: {
        ...base.settings.notifications,
        ...(raw.settings?.notifications || {}),
      },
    },
    customIdeas: {
      ...base.customIdeas,
      ...(raw.customIdeas || {}),
    },
  };
}

function itemKindLabel(kind) {
  if (kind === 'big') return 'Big date';
  if (kind === 'biweekly') return 'Date night';
  return 'Small gesture';
}

function readableDate(value) {
  const d = parseDate(value);
  if (Number.isNaN(d.getTime())) return '';
  return `${fmtDate(d)} · ${d.toLocaleDateString(undefined, { weekday: 'short' })}`;
}

function getIdeasByScope(profile, customIdeas) {
  const base = ideasFor(profile?.partnerKind);
  return {
    big: [...base.big, ...(customIdeas?.big || [])],
    biweekly: [...base.biweekly, ...(customIdeas?.biweekly || [])],
    small: [...base.small, ...(customIdeas?.small || [])],
  };
}

function scheduleRows(schedule, ideaMap) {
  const rows = [];
  if (schedule?.big) rows.push({ kind: 'big', item: schedule.big, idea: ideaMap.get(schedule.big.ideaId) });
  schedule?.biweekly?.forEach(item => rows.push({ kind: 'biweekly', item, idea: ideaMap.get(item.ideaId) }));
  schedule?.small?.forEach(item => rows.push({ kind: 'small', item, idea: ideaMap.get(item.ideaId) }));
  return rows
    .filter(row => row.item && row.idea)
    .sort((a, b) => parseDate(a.item.date) - parseDate(b.item.date));
}

function AppShell() {
  const [state, setState] = useState(freshState());
  const [loaded, setLoaded] = useState(false);
  const [activeTab, setActiveTab] = useState('today');
  const [selectedRow, setSelectedRow] = useState(null);

  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(STORAGE_KEY)
      .then(raw => {
        if (!alive) return;
        setState(migrateState(raw ? JSON.parse(raw) : null));
      })
      .catch(() => {
        if (alive) setState(freshState());
      })
      .finally(() => {
        if (alive) setLoaded(true);
      });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!loaded) return;
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(state)).catch(() => {});
  }, [loaded, state]);

  const themeName = state.settings?.theme || 'coral';
  const colors = C(themeName);
  const styles = useMemo(() => makeStyles(colors, themeName), [colors, themeName]);

  const scopedIdeas = useMemo(
    () => getIdeasByScope(state.profile, state.customIdeas),
    [state.profile, state.customIdeas],
  );

  const ideaMap = useMemo(() => {
    const map = new Map();
    Object.values(scopedIdeas).flat().forEach(idea => map.set(idea.id, idea));
    return map;
  }, [scopedIdeas]);

  const rows = useMemo(() => scheduleRows(state.schedule, ideaMap), [state.schedule, ideaMap]);
  const points = computePoints(state);
  const streak = computeStreakWeeks(state);
  const level = getLevel(points);

  const patchState = updater => setState(prev => (typeof updater === 'function' ? updater(prev) : updater));

  const regenerate = () => {
    patchState(prev => ({
      ...prev,
      schedule: generateSchedule(
        prev.profile,
        prev.customIdeas,
        new Date(),
        prev.blacklist || [],
        prev.settings?.budget,
        prev.settings?.smallCadence,
        prev.favorites || [],
      ),
      nextSchedule: null,
    }));
    setActiveTab('today');
  };

  const toggleDone = id => {
    patchState(prev => {
      const completions = { ...(prev.completions || {}) };
      if (completions[id]?.done) delete completions[id];
      else completions[id] = { done: true, completedAt: Date.now() };
      return { ...prev, completions };
    });
  };

  const toggleFavorite = ideaId => {
    patchState(prev => {
      const favorites = new Set(prev.favorites || []);
      if (favorites.has(ideaId)) favorites.delete(ideaId);
      else favorites.add(ideaId);
      return { ...prev, favorites: [...favorites] };
    });
  };

  const resetApp = () => {
    const perform = () => {
      AsyncStorage.removeItem(STORAGE_KEY).catch(() => {});
      setState(freshState());
      setActiveTab('today');
    };

    if (Platform.OS === 'web') {
      if (window.confirm('Reset betterrr native?')) perform();
      return;
    }

    Alert.alert('Reset betterrr?', 'This clears the native app data on this device.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Reset', style: 'destructive', onPress: perform },
    ]);
  };

  const finishOnboarding = profile => {
    patchState(prev => ({
      ...prev,
      profile,
      onboarded: true,
      schedule: generateSchedule(
        profile,
        prev.customIdeas,
        new Date(),
        prev.blacklist || [],
        prev.settings?.budget,
        prev.settings?.smallCadence,
        prev.favorites || [],
      ),
      nextSchedule: null,
    }));
  };

  if (!loaded) {
    return (
      <SafeAreaView style={styles.loading}>
        <StatusBar barStyle={themeName === 'dark' ? 'light-content' : 'dark-content'} />
        <Image source={require('./assets/icon.png')} style={styles.loadingLogo} />
      </SafeAreaView>
    );
  }

  if (!state.onboarded) {
    return (
      <SafeAreaView style={styles.app}>
        <StatusBar barStyle={themeName === 'dark' ? 'light-content' : 'dark-content'} />
        <OnboardingScreen
          colors={colors}
          styles={styles}
          initial={state.profile}
          onDone={finishOnboarding}
        />
      </SafeAreaView>
    );
  }

  let content = null;
  if (activeTab === 'today') {
    content = (
      <TodayScreen
        colors={colors}
        styles={styles}
        state={state}
        rows={rows}
        points={points}
        streak={streak}
        level={level}
        onOpen={setSelectedRow}
        onToggleDone={toggleDone}
        onRegenerate={regenerate}
        setTab={setActiveTab}
      />
    );
  } else if (activeTab === 'plan') {
    content = (
      <PlanScreen
        colors={colors}
        styles={styles}
        rows={rows}
        completions={state.completions}
        onOpen={setSelectedRow}
        onToggleDone={toggleDone}
        onRegenerate={regenerate}
      />
    );
  } else if (activeTab === 'ideas') {
    content = (
      <IdeasScreen
        colors={colors}
        styles={styles}
        state={state}
        scopedIdeas={scopedIdeas}
        onFavorite={toggleFavorite}
        patchState={patchState}
      />
    );
  } else if (activeTab === 'profile') {
    content = (
      <ProfileScreen
        colors={colors}
        styles={styles}
        state={state}
        patchState={patchState}
        regenerate={regenerate}
      />
    );
  } else {
    content = (
      <MoreScreen
        colors={colors}
        styles={styles}
        state={state}
        level={level}
        points={points}
        patchState={patchState}
        regenerate={regenerate}
        resetApp={resetApp}
      />
    );
  }

  return (
    <SafeAreaView style={styles.app}>
      <StatusBar barStyle={themeName === 'dark' ? 'light-content' : 'dark-content'} />
      <View style={styles.header}>
        <View style={styles.headerIdentity}>
          <Image source={require('./assets/icon.png')} style={styles.logo} />
          <View style={styles.headerTextWrap}>
            <Text style={styles.headerTitle} numberOfLines={1}>betterrr</Text>
            <Text style={styles.headerSub} numberOfLines={1}>{state.profile.partnerName || 'Your partner'}</Text>
          </View>
        </View>
        <Pressable style={styles.iconButton} onPress={regenerate} accessibilityLabel="Regenerate plan">
          <RefreshCw size={18} color={colors.plum} />
        </Pressable>
      </View>

      <View style={styles.content}>{content}</View>

      <NativeTabBar
        colors={colors}
        styles={styles}
        active={activeTab}
        onChange={setActiveTab}
      />

      <DetailModal
        colors={colors}
        styles={styles}
        row={selectedRow}
        done={selectedRow ? !!state.completions?.[selectedRow.item.id]?.done : false}
        onToggleDone={toggleDone}
        onClose={() => setSelectedRow(null)}
      />
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AppShell />
    </SafeAreaProvider>
  );
}

function OnboardingScreen({ colors, styles, initial, onDone }) {
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState(() => ({
    ...freshState().profile,
    ...(initial || {}),
    categories: {
      ...freshState().profile.categories,
      ...(initial?.categories || {}),
    },
  }));
  const [bucket, setBucket] = useState('loves');

  const update = patch => setDraft(prev => ({ ...prev, ...patch }));

  const toggleLoveLanguage = value => {
    setDraft(prev => {
      const current = new Set(prev.loveLanguages || []);
      if (current.has(value)) current.delete(value);
      else current.add(value);
      return { ...prev, loveLanguages: [...current] };
    });
  };

  const togglePref = (category, value) => {
    setDraft(prev => {
      const categories = { ...(prev.categories || {}) };
      const currentCategory = {
        loves: [],
        likes: [],
        dislikes: [],
        ...(categories[category] || {}),
      };

      const nextCategory = {
        loves: currentCategory.loves.filter(item => item !== value),
        likes: currentCategory.likes.filter(item => item !== value),
        dislikes: currentCategory.dislikes.filter(item => item !== value),
      };

      const existsInBucket = currentCategory[bucket]?.includes(value);
      if (!existsInBucket) nextCategory[bucket] = [...nextCategory[bucket], value];
      categories[category] = nextCategory;
      return { ...prev, categories };
    });
  };

  const save = () => {
    const partnerName = draft.partnerName.trim();
    onDone({
      ...draft,
      partnerName: partnerName || 'Babe',
      userName: draft.userName.trim(),
      city: draft.city.trim(),
      bio: draft.bio.trim(),
    });
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={styles.onboardingScroll} keyboardShouldPersistTaps="handled">
        <View style={styles.onboardingHero}>
          <Image source={require('./assets/icon.png')} style={styles.onboardingLogo} />
          <View style={styles.heroCopy}>
            <Text style={styles.heroKicker}>betterrr native</Text>
            <Text style={styles.heroTitle}>Relationship planning, on-device.</Text>
          </View>
        </View>

        {step === 0 && (
          <View style={styles.panel}>
            <Text style={styles.sectionTitle}>Names</Text>
            <Field label="Your name" value={draft.userName} onChangeText={text => update({ userName: text })} styles={styles} />
            <Field label="Partner name" value={draft.partnerName} onChangeText={text => update({ partnerName: text })} styles={styles} />
            <Field label="City" value={draft.city} onChangeText={text => update({ city: text })} styles={styles} />
            <Text style={styles.fieldLabel}>Partner</Text>
            <View style={styles.segment}>
              {[
                ['girlfriend', 'Girlfriend'],
                ['boyfriend', 'Boyfriend'],
                ['neutral', 'Partner'],
              ].map(([id, label]) => (
                <Pressable
                  key={id}
                  style={[styles.segmentButton, draft.partnerKind === id && styles.segmentButtonActive]}
                  onPress={() => update({ partnerKind: id })}
                >
                  <Text style={[styles.segmentText, draft.partnerKind === id && styles.segmentTextActive]}>{label}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        )}

        {step === 1 && (
          <View style={styles.panel}>
            <Text style={styles.sectionTitle}>Rhythm</Text>
            <Field label="Birthday" value={draft.birthday} placeholder="YYYY-MM-DD" onChangeText={text => update({ birthday: text })} styles={styles} />
            <Field label="Anniversary" value={draft.anniversary} placeholder="YYYY-MM-DD" onChangeText={text => update({ anniversary: text })} styles={styles} />
            <Text style={styles.fieldLabel}>Love languages</Text>
            <ChipWrap>
              {LOVE_LANGUAGES.map(value => (
                <Chip
                  key={value}
                  label={value}
                  active={(draft.loveLanguages || []).includes(value)}
                  onPress={() => toggleLoveLanguage(value)}
                  styles={styles}
                />
              ))}
            </ChipWrap>
          </View>
        )}

        {step === 2 && (
          <View style={styles.panel}>
            <View style={styles.rowBetween}>
              <Text style={styles.sectionTitle}>Preferences</Text>
              <View style={styles.miniSegment}>
                {[
                  ['loves', 'Love'],
                  ['likes', 'Like'],
                  ['dislikes', 'Avoid'],
                ].map(([id, label]) => (
                  <Pressable
                    key={id}
                    style={[styles.miniSegmentButton, bucket === id && styles.miniSegmentButtonActive]}
                    onPress={() => setBucket(id)}
                  >
                    <Text style={[styles.miniSegmentText, bucket === id && styles.miniSegmentTextActive]}>{label}</Text>
                  </Pressable>
                ))}
              </View>
            </View>

            {Object.entries(QUICK_PREFS).map(([category, values]) => (
              <View key={category} style={styles.prefGroup}>
                <Text style={styles.fieldLabel}>{category}</Text>
                <ChipWrap>
                  {values.map(value => {
                    const categoryPrefs = draft.categories?.[category] || {};
                    const active = (categoryPrefs[bucket] || []).includes(value);
                    return (
                      <Chip
                        key={value}
                        label={value}
                        active={active}
                        onPress={() => togglePref(category, value)}
                        styles={styles}
                      />
                    );
                  })}
                </ChipWrap>
              </View>
            ))}
          </View>
        )}

        {step === 3 && (
          <View style={styles.panel}>
            <Text style={styles.sectionTitle}>Bio</Text>
            <TextInput
              multiline
              value={draft.bio}
              onChangeText={text => update({ bio: text })}
              placeholder="Notes, routines, favorites, no-goes"
              placeholderTextColor={colors.plumLight}
              style={[styles.input, styles.textArea]}
            />
          </View>
        )}

        <View style={styles.onboardingActions}>
          <Pressable
            style={[styles.secondaryButton, step === 0 && styles.disabledButton]}
            disabled={step === 0}
            onPress={() => setStep(s => Math.max(0, s - 1))}
          >
            <Text style={styles.secondaryButtonText}>Back</Text>
          </Pressable>
          <Pressable
            style={styles.primaryButton}
            onPress={step === 3 ? save : () => setStep(s => Math.min(3, s + 1))}
          >
            <Text style={styles.primaryButtonText}>{step === 3 ? 'Generate plan' : 'Continue'}</Text>
            {step === 3 ? <Sparkles size={18} color="#fff" /> : <ChevronRight size={18} color="#fff" />}
          </Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function TodayScreen({
  colors,
  styles,
  state,
  rows,
  points,
  streak,
  level,
  onOpen,
  onToggleDone,
  onRegenerate,
  setTab,
}) {
  const today = dateKey(new Date());
  const todayRows = rows.filter(row => row.item.date === today);
  const nextRows = rows.filter(row => !state.completions?.[row.item.id]?.done).slice(0, 3);
  const bigRow = rows.find(row => row.kind === 'big');

  return (
    <ScrollView contentContainerStyle={styles.scrollBody}>
      <View style={styles.dashboardHero}>
        <View style={styles.heroTopLine}>
          <Text style={styles.heroKicker}>Current level</Text>
          <View style={styles.levelPill}>
            <Text style={styles.levelPillText}>{level.lvl.name}</Text>
          </View>
        </View>
        <Text style={styles.dashboardTitle} numberOfLines={2}>
          {state.profile.partnerName ? `${state.profile.partnerName}'s plan` : 'This month'}
        </Text>
        <View style={styles.statGrid}>
          <Stat label="Points" value={String(points)} styles={styles} />
          <Stat label="Streak" value={`${streak} wk`} styles={styles} />
          <Stat label="Next" value={nextRows[0] ? fmtDate(parseDate(nextRows[0].item.date)) : 'Set'} styles={styles} />
        </View>
      </View>

      {bigRow && (
        <Pressable style={styles.featureCard} onPress={() => onOpen(bigRow)}>
          <View style={styles.featureIcon}>
            <Text style={styles.ideaEmoji}>{bigRow.idea.icon || '♡'}</Text>
          </View>
          <View style={styles.featureText}>
            <Text style={styles.eyebrow}>Monthly big date</Text>
            <Text style={styles.cardTitle} numberOfLines={2}>{bigRow.idea.title}</Text>
            <Text style={styles.metaText}>{readableDate(bigRow.item.date)} · {bigRow.idea.cost || 'Cost varies'}</Text>
          </View>
          <ChevronRight size={20} color={colors.plumLight} />
        </Pressable>
      )}

      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Today</Text>
        <Pressable style={styles.textButton} onPress={() => setTab('plan')}>
          <Text style={styles.textButtonText}>Plan</Text>
        </Pressable>
      </View>

      {todayRows.length === 0 ? (
        <EmptyState styles={styles} icon={Gift} title="No scheduled item today" text="Use next up or regenerate the plan." />
      ) : (
        todayRows.map(row => (
          <ScheduleCard
            key={row.item.id}
            colors={colors}
            styles={styles}
            row={row}
            done={!!state.completions?.[row.item.id]?.done}
            onOpen={() => onOpen(row)}
            onToggleDone={() => onToggleDone(row.item.id)}
          />
        ))
      )}

      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Next up</Text>
        <Pressable style={styles.textButton} onPress={onRegenerate}>
          <Text style={styles.textButtonText}>Regenerate</Text>
        </Pressable>
      </View>

      {nextRows.map(row => (
        <ScheduleCard
          key={row.item.id}
          colors={colors}
          styles={styles}
          row={row}
          done={!!state.completions?.[row.item.id]?.done}
          onOpen={() => onOpen(row)}
          onToggleDone={() => onToggleDone(row.item.id)}
        />
      ))}
    </ScrollView>
  );
}

function PlanScreen({ colors, styles, rows, completions, onOpen, onToggleDone, onRegenerate }) {
  const sections = [
    ['big', 'Big date'],
    ['biweekly', 'Date nights'],
    ['small', 'Small gestures'],
  ];

  return (
    <ScrollView contentContainerStyle={styles.scrollBody}>
      <View style={styles.sectionHeader}>
        <Text style={styles.screenTitle}>Plan</Text>
        <Pressable style={styles.compactButton} onPress={onRegenerate}>
          <RefreshCw size={16} color={colors.primaryDeep} />
          <Text style={styles.compactButtonText}>New</Text>
        </Pressable>
      </View>

      {sections.map(([kind, title]) => {
        const scoped = rows.filter(row => row.kind === kind);
        return (
          <View key={kind} style={styles.planSection}>
            <Text style={styles.sectionTitle}>{title}</Text>
            {scoped.length === 0 ? (
              <EmptyState styles={styles} icon={ClipboardList} title="Nothing planned" text="Generate a fresh schedule." compact />
            ) : (
              scoped.map(row => (
                <ScheduleCard
                  key={row.item.id}
                  colors={colors}
                  styles={styles}
                  row={row}
                  done={!!completions?.[row.item.id]?.done}
                  onOpen={() => onOpen(row)}
                  onToggleDone={() => onToggleDone(row.item.id)}
                />
              ))
            )}
          </View>
        );
      })}
    </ScrollView>
  );
}

function IdeasScreen({ colors, styles, state, scopedIdeas, onFavorite, patchState }) {
  const [scope, setScope] = useState('small');
  const [query, setQuery] = useState('');
  const [addOpen, setAddOpen] = useState(false);

  const ranked = useMemo(() => {
    const base = rankIdeas(scopedIdeas[scope] || [], state.profile, state.blacklist || [], {
      budget: state.settings?.budget,
      scope,
      favorites: state.favorites || [],
    });
    const q = query.trim().toLowerCase();
    return (q
      ? base.filter(idea => `${idea.title} ${idea.blurb || ''} ${(idea.tags || []).join(' ')}`.toLowerCase().includes(q))
      : base).slice(0, 80);
  }, [query, scope, scopedIdeas, state.blacklist, state.favorites, state.profile, state.settings?.budget]);

  return (
    <>
      <ScrollView contentContainerStyle={styles.scrollBody}>
        <Text style={styles.screenTitle}>Ideas</Text>

        <View style={styles.segment}>
          {[
            ['small', 'Small'],
            ['biweekly', 'Date'],
            ['big', 'Big'],
          ].map(([id, label]) => (
            <Pressable
              key={id}
              style={[styles.segmentButton, scope === id && styles.segmentButtonActive]}
              onPress={() => setScope(id)}
            >
              <Text style={[styles.segmentText, scope === id && styles.segmentTextActive]}>{label}</Text>
            </Pressable>
          ))}
        </View>

        <View style={styles.searchBox}>
          <Search size={18} color={colors.plumLight} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search ideas"
            placeholderTextColor={colors.plumLight}
            style={styles.searchInput}
          />
        </View>

        <Pressable style={styles.addIdeaButton} onPress={() => setAddOpen(true)}>
          <Plus size={18} color="#fff" />
          <Text style={styles.primaryButtonText}>Add custom idea</Text>
        </Pressable>

        {ranked.map(idea => (
          <IdeaCard
            key={idea.id}
            colors={colors}
            styles={styles}
            idea={idea}
            favorite={(state.favorites || []).includes(idea.id)}
            onFavorite={() => onFavorite(idea.id)}
          />
        ))}
      </ScrollView>
      <AddIdeaModal
        colors={colors}
        styles={styles}
        open={addOpen}
        scope={scope}
        onClose={() => setAddOpen(false)}
        onSave={idea => {
          patchState(prev => ({
            ...prev,
            customIdeas: {
              ...prev.customIdeas,
              [scope]: [...(prev.customIdeas?.[scope] || []), idea],
            },
          }));
          setAddOpen(false);
        }}
      />
    </>
  );
}

function ProfileScreen({ colors, styles, state, patchState, regenerate }) {
  const [bucket, setBucket] = useState('loves');
  const profile = state.profile;

  const patchProfile = patch => patchState(prev => ({ ...prev, profile: { ...prev.profile, ...patch } }));

  const toggleLoveLanguage = value => {
    patchState(prev => {
      const current = new Set(prev.profile.loveLanguages || []);
      if (current.has(value)) current.delete(value);
      else current.add(value);
      return { ...prev, profile: { ...prev.profile, loveLanguages: [...current] } };
    });
  };

  const togglePref = (category, value) => {
    patchState(prev => {
      const categories = { ...(prev.profile.categories || {}) };
      const currentCategory = {
        loves: [],
        likes: [],
        dislikes: [],
        ...(categories[category] || {}),
      };
      const nextCategory = {
        loves: currentCategory.loves.filter(item => item !== value),
        likes: currentCategory.likes.filter(item => item !== value),
        dislikes: currentCategory.dislikes.filter(item => item !== value),
      };
      const existsInBucket = currentCategory[bucket]?.includes(value);
      if (!existsInBucket) nextCategory[bucket] = [...nextCategory[bucket], value];
      categories[category] = nextCategory;
      return { ...prev, profile: { ...prev.profile, categories } };
    });
  };

  return (
    <ScrollView contentContainerStyle={styles.scrollBody} keyboardShouldPersistTaps="handled">
      <View style={styles.sectionHeader}>
        <Text style={styles.screenTitle}>Profile</Text>
        <Pressable style={styles.compactButton} onPress={regenerate}>
          <Sparkles size={16} color={colors.primaryDeep} />
          <Text style={styles.compactButtonText}>Apply</Text>
        </Pressable>
      </View>

      <View style={styles.panel}>
        <Field label="Your name" value={profile.userName} onChangeText={text => patchProfile({ userName: text })} styles={styles} />
        <Field label="Partner name" value={profile.partnerName} onChangeText={text => patchProfile({ partnerName: text })} styles={styles} />
        <Field label="City" value={profile.city} onChangeText={text => patchProfile({ city: text })} styles={styles} />
        <Field label="Birthday" value={profile.birthday} placeholder="YYYY-MM-DD" onChangeText={text => patchProfile({ birthday: text })} styles={styles} />
        <Field label="Anniversary" value={profile.anniversary} placeholder="YYYY-MM-DD" onChangeText={text => patchProfile({ anniversary: text })} styles={styles} />
      </View>

      <View style={styles.panel}>
        <Text style={styles.sectionTitle}>Love languages</Text>
        <ChipWrap>
          {LOVE_LANGUAGES.map(value => (
            <Chip
              key={value}
              label={value}
              active={(profile.loveLanguages || []).includes(value)}
              onPress={() => toggleLoveLanguage(value)}
              styles={styles}
            />
          ))}
        </ChipWrap>
      </View>

      <View style={styles.panel}>
        <View style={styles.rowBetween}>
          <Text style={styles.sectionTitle}>Preferences</Text>
          <View style={styles.miniSegment}>
            {[
              ['loves', 'Love'],
              ['likes', 'Like'],
              ['dislikes', 'Avoid'],
            ].map(([id, label]) => (
              <Pressable
                key={id}
                style={[styles.miniSegmentButton, bucket === id && styles.miniSegmentButtonActive]}
                onPress={() => setBucket(id)}
              >
                <Text style={[styles.miniSegmentText, bucket === id && styles.miniSegmentTextActive]}>{label}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        {Object.entries(QUICK_PREFS).map(([category, values]) => (
          <View key={category} style={styles.prefGroup}>
            <Text style={styles.fieldLabel}>{category}</Text>
            <ChipWrap>
              {values.map(value => {
                const active = (profile.categories?.[category]?.[bucket] || []).includes(value);
                return (
                  <Chip
                    key={value}
                    label={value}
                    active={active}
                    onPress={() => togglePref(category, value)}
                    styles={styles}
                  />
                );
              })}
            </ChipWrap>
          </View>
        ))}
      </View>

      <View style={styles.panel}>
        <Text style={styles.sectionTitle}>Bio</Text>
        <TextInput
          multiline
          value={profile.bio}
          onChangeText={text => patchProfile({ bio: text })}
          placeholder="Notes, routines, favorites, no-goes"
          placeholderTextColor={colors.plumLight}
          style={[styles.input, styles.textArea]}
        />
      </View>
    </ScrollView>
  );
}

function MoreScreen({ colors, styles, state, level, points, patchState, regenerate, resetApp }) {
  const [note, setNote] = useState('');

  const addMemory = () => {
    const trimmed = note.trim();
    if (!trimmed) return;
    patchState(prev => ({
      ...prev,
      memories: [
        {
          id: `mem_${Date.now()}`,
          title: trimmed.slice(0, 48),
          note: trimmed,
          date: dateKey(new Date()),
        },
        ...(prev.memories || []),
      ],
    }));
    setNote('');
  };

  const deleteMemory = id => {
    patchState(prev => ({
      ...prev,
      memories: (prev.memories || []).filter(memory => memory.id !== id),
    }));
  };

  return (
    <ScrollView contentContainerStyle={styles.scrollBody} keyboardShouldPersistTaps="handled">
      <Text style={styles.screenTitle}>More</Text>

      <View style={styles.panel}>
        <View style={styles.rowBetween}>
          <View>
            <Text style={styles.eyebrow}>Progress</Text>
            <Text style={styles.sectionTitle}>{level.lvl.name}</Text>
          </View>
          <Text style={styles.pointsBadge}>{points} pts</Text>
        </View>
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${Math.round(level.pct * 100)}%` }]} />
        </View>
      </View>

      <View style={styles.panel}>
        <Text style={styles.sectionTitle}>Journal</Text>
        <TextInput
          multiline
          value={note}
          onChangeText={setNote}
          placeholder="Memory, win, or follow-up"
          placeholderTextColor={colors.plumLight}
          style={[styles.input, styles.textAreaSmall]}
        />
        <Pressable style={styles.primaryButton} onPress={addMemory}>
          <Plus size={18} color="#fff" />
          <Text style={styles.primaryButtonText}>Add memory</Text>
        </Pressable>
        {(state.memories || []).slice(0, 8).map(memory => (
          <View key={memory.id} style={styles.memoryRow}>
            <View style={styles.memoryText}>
              <Text style={styles.cardTitle} numberOfLines={1}>{memory.title}</Text>
              <Text style={styles.metaText}>{memory.date}</Text>
            </View>
            <Pressable style={styles.smallIconButton} onPress={() => deleteMemory(memory.id)}>
              <Trash2 size={16} color={colors.plumLight} />
            </Pressable>
          </View>
        ))}
      </View>

      <SettingsPanel
        colors={colors}
        styles={styles}
        state={state}
        patchState={patchState}
        regenerate={regenerate}
        resetApp={resetApp}
      />
    </ScrollView>
  );
}

function SettingsPanel({ colors, styles, state, patchState, regenerate, resetApp }) {
  return (
    <View style={styles.panel}>
      <Text style={styles.sectionTitle}>Settings</Text>

      <Text style={styles.fieldLabel}>Theme</Text>
      <ChipWrap>
        {Object.keys(THEMES).map(name => (
          <Chip
            key={name}
            label={name}
            active={(state.settings?.theme || 'coral') === name}
            onPress={() => patchState(prev => ({ ...prev, settings: { ...prev.settings, theme: name } }))}
            styles={styles}
          />
        ))}
      </ChipWrap>

      <Text style={styles.fieldLabel}>Budget</Text>
      <ChipWrap>
        {BUDGETS.map(budget => (
          <Chip
            key={budget.id}
            label={budget.label}
            active={(state.settings?.budget || 'relaxed') === budget.id}
            onPress={() => patchState(prev => ({ ...prev, settings: { ...prev.settings, budget: budget.id } }))}
            styles={styles}
          />
        ))}
      </ChipWrap>

      <Text style={styles.fieldLabel}>Small gestures</Text>
      <ChipWrap>
        {SMALL_CADENCES.map(cadence => (
          <Chip
            key={cadence.id}
            label={`${cadence.label} ${cadence.perWeek}/wk`}
            active={(state.settings?.smallCadence || 'light') === cadence.id}
            onPress={() => patchState(prev => ({ ...prev, settings: { ...prev.settings, smallCadence: cadence.id } }))}
            styles={styles}
          />
        ))}
      </ChipWrap>

      <View style={styles.settingsActions}>
        <Pressable style={styles.primaryButton} onPress={regenerate}>
          <RefreshCw size={18} color="#fff" />
          <Text style={styles.primaryButtonText}>Regenerate plan</Text>
        </Pressable>
        <Pressable style={styles.dangerButton} onPress={resetApp}>
          <Trash2 size={18} color={colors.primaryDeep} />
          <Text style={styles.dangerButtonText}>Reset app</Text>
        </Pressable>
      </View>
    </View>
  );
}

function NativeTabBar({ colors, styles, active, onChange }) {
  return (
    <View style={styles.tabBar}>
      {TABS.map(tab => {
        const Icon = tab.icon;
        const isActive = active === tab.id;
        return (
          <Pressable
            key={tab.id}
            style={[styles.tabItem, isActive && styles.tabItemActive]}
            onPress={() => onChange(tab.id)}
          >
            <Icon size={20} color={isActive ? '#fff' : colors.plumLight} />
            <Text style={[styles.tabLabel, isActive && styles.tabLabelActive]} numberOfLines={1}>
              {tab.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function DetailModal({ colors, styles, row, done, onToggleDone, onClose }) {
  if (!row) return null;
  const checklist = row.item.checklist?.length ? row.item.checklist : defaultChecklist(row.idea);

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalSheet}>
          <View style={styles.modalHeader}>
            <View style={styles.modalTitleWrap}>
              <Text style={styles.eyebrow}>{itemKindLabel(row.kind)} · {readableDate(row.item.date)}</Text>
              <Text style={styles.modalTitle}>{row.idea.title}</Text>
            </View>
            <Pressable style={styles.iconButton} onPress={onClose}>
              <X size={20} color={colors.plum} />
            </Pressable>
          </View>
          {!!row.idea.blurb && <Text style={styles.bodyText}>{row.idea.blurb}</Text>}
          <View style={styles.metaPills}>
            <Text style={styles.metaPill}>{row.idea.duration || 'Flexible'}</Text>
            <Text style={styles.metaPill}>{row.idea.cost || 'Cost varies'}</Text>
          </View>

          <Text style={styles.sectionTitle}>Checklist</Text>
          {checklist.map((item, index) => (
            <View key={`${item.label}-${index}`} style={styles.checkRow}>
              <CircleCheck size={18} color={colors.primaryDeep} />
              <Text style={styles.checkText}>{item.label || item}</Text>
            </View>
          ))}

          <Pressable style={done ? styles.doneButton : styles.primaryButton} onPress={() => onToggleDone(row.item.id)}>
            <Check size={18} color="#fff" />
            <Text style={styles.primaryButtonText}>{done ? 'Completed' : 'Mark done'}</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

function AddIdeaModal({ colors, styles, open, scope, onClose, onSave }) {
  const [title, setTitle] = useState('');
  const [duration, setDuration] = useState('');
  const [cost, setCost] = useState('');
  const [tags, setTags] = useState('');

  const save = () => {
    const trimmed = title.trim();
    if (!trimmed) return;
    onSave({
      id: `custom_${scope}_${Date.now()}`,
      title: trimmed,
      icon: '♡',
      duration: duration.trim() || 'Flexible',
      cost: cost.trim() || 'Varies',
      blurb: scope === 'small' ? undefined : 'Custom idea',
      tags: tags.split(',').map(tag => tag.trim()).filter(Boolean),
      audience: 'neutral',
    });
    setTitle('');
    setDuration('');
    setCost('');
    setTags('');
  };

  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalBackdrop}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.modalKeyboard}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Custom idea</Text>
              <Pressable style={styles.iconButton} onPress={onClose}>
                <X size={20} color={colors.plum} />
              </Pressable>
            </View>
            <Field label="Title" value={title} onChangeText={setTitle} styles={styles} />
            <Field label="Duration" value={duration} placeholder="30 min" onChangeText={setDuration} styles={styles} />
            <Field label="Cost" value={cost} placeholder="$20" onChangeText={setCost} styles={styles} />
            <Field label="Tags" value={tags} placeholder="coffee, cozy, books" onChangeText={setTags} styles={styles} />
            <Pressable style={styles.primaryButton} onPress={save}>
              <Plus size={18} color="#fff" />
              <Text style={styles.primaryButtonText}>Save idea</Text>
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

function Field({ label, value, onChangeText, placeholder, styles }) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder || label}
        placeholderTextColor={styles.palette.plumLight}
        style={styles.input}
      />
    </View>
  );
}

function ChipWrap({ children }) {
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{children}</View>;
}

function Chip({ label, active, onPress, styles }) {
  return (
    <Pressable style={[styles.chip, active && styles.chipActive]} onPress={onPress}>
      <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
    </Pressable>
  );
}

function ScheduleCard({ colors, styles, row, done, onOpen, onToggleDone }) {
  const DoneIcon = done ? CircleCheck : Circle;
  return (
    <Pressable style={[styles.scheduleCard, done && styles.scheduleCardDone]} onPress={onOpen}>
      <Pressable style={styles.doneToggle} onPress={onToggleDone} accessibilityLabel="Toggle done">
        <DoneIcon size={24} color={done ? colors.primaryDeep : colors.plumLight} />
      </Pressable>
      <View style={styles.ideaIcon}>
        <Text style={styles.ideaEmoji}>{row.idea.icon || '♡'}</Text>
      </View>
      <View style={styles.cardText}>
        <Text style={styles.eyebrow}>{itemKindLabel(row.kind)} · {readableDate(row.item.date)}</Text>
        <Text style={styles.cardTitle} numberOfLines={2}>{row.idea.title}</Text>
        <Text style={styles.metaText} numberOfLines={1}>
          {row.idea.duration || 'Flexible'} · {row.idea.cost || 'Cost varies'}
        </Text>
      </View>
      <ChevronRight size={18} color={colors.plumLight} />
    </Pressable>
  );
}

function IdeaCard({ colors, styles, idea, favorite, onFavorite }) {
  return (
    <View style={styles.ideaCard}>
      <View style={styles.ideaIconLarge}>
        <Text style={styles.ideaEmojiLarge}>{idea.icon || '♡'}</Text>
      </View>
      <View style={styles.ideaContent}>
        <Text style={styles.cardTitle} numberOfLines={2}>{idea.title}</Text>
        {!!idea.blurb && <Text style={styles.bodyText} numberOfLines={2}>{idea.blurb}</Text>}
        <View style={styles.metaPills}>
          <Text style={styles.metaPill}>{idea.duration || 'Flexible'}</Text>
          <Text style={styles.metaPill}>{idea.cost || 'Cost varies'}</Text>
        </View>
      </View>
      <Pressable style={styles.smallIconButton} onPress={onFavorite}>
        <Star
          size={19}
          color={favorite ? colors.primaryDeep : colors.plumLight}
          fill={favorite ? colors.primaryDeep : 'transparent'}
        />
      </Pressable>
    </View>
  );
}

function Stat({ label, value, styles }) {
  return (
    <View style={styles.statCard}>
      <Text style={styles.statValue} numberOfLines={1}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

function EmptyState({ styles, icon: Icon, title, text, compact }) {
  return (
    <View style={[styles.emptyState, compact && styles.emptyStateCompact]}>
      <Icon size={22} color={styles.palette.plumLight} />
      <View style={styles.emptyText}>
        <Text style={styles.emptyTitle}>{title}</Text>
        <Text style={styles.metaText}>{text}</Text>
      </View>
    </View>
  );
}

function makeStyles(t, themeName) {
  const isDark = themeName === 'dark';
  const surface = isDark ? t.card : '#ffffff';
  const surfaceSoft = isDark ? t.cardElevated : '#F7FBFA';
  const border = isDark ? '#2D2A33' : '#E8E1D9';
  const accentSoft = isDark ? '#24343D' : '#E6F3EE';

  const styles = StyleSheet.create({
    flex: {
      flex: 1,
    },
    app: {
      flex: 1,
      backgroundColor: t.cream,
    },
    loading: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: t.cream,
    },
    loadingLogo: {
      width: 72,
      height: 72,
      borderRadius: 18,
    },
    header: {
      minHeight: 66,
      paddingHorizontal: 18,
      paddingTop: 8,
      paddingBottom: 10,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: t.cream,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: border,
    },
    headerIdentity: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      flex: 1,
      minWidth: 0,
    },
    logo: {
      width: 38,
      height: 38,
      borderRadius: 10,
    },
    headerTextWrap: {
      flex: 1,
      minWidth: 0,
    },
    headerTitle: {
      fontSize: 18,
      lineHeight: 22,
      fontWeight: '900',
      color: t.plum,
    },
    headerSub: {
      fontSize: 12,
      lineHeight: 16,
      fontWeight: '700',
      color: t.plumLight,
    },
    content: {
      flex: 1,
    },
    scrollBody: {
      paddingHorizontal: 18,
      paddingTop: 18,
      paddingBottom: 112,
      gap: 14,
    },
    onboardingScroll: {
      paddingHorizontal: 18,
      paddingTop: 18,
      paddingBottom: 34,
      gap: 16,
    },
    onboardingHero: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      paddingVertical: 8,
    },
    onboardingLogo: {
      width: 58,
      height: 58,
      borderRadius: 16,
    },
    heroCopy: {
      flex: 1,
      minWidth: 0,
    },
    heroKicker: {
      fontSize: 12,
      lineHeight: 16,
      fontWeight: '900',
      color: t.primaryDeep,
      textTransform: 'uppercase',
    },
    heroTitle: {
      fontSize: 30,
      lineHeight: 34,
      fontWeight: '900',
      color: t.plum,
    },
    dashboardHero: {
      borderRadius: 8,
      padding: 18,
      backgroundColor: isDark ? t.plumBg : '#263238',
      gap: 14,
    },
    heroTopLine: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
    },
    levelPill: {
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 999,
      backgroundColor: t.primary,
    },
    levelPillText: {
      color: '#fff',
      fontSize: 12,
      fontWeight: '900',
    },
    dashboardTitle: {
      color: '#fff',
      fontSize: 31,
      lineHeight: 35,
      fontWeight: '900',
    },
    statGrid: {
      flexDirection: 'row',
      gap: 10,
    },
    statCard: {
      flex: 1,
      minHeight: 72,
      borderRadius: 8,
      padding: 12,
      backgroundColor: 'rgba(255,255,255,0.12)',
      justifyContent: 'center',
    },
    statValue: {
      color: '#fff',
      fontSize: 20,
      fontWeight: '900',
    },
    statLabel: {
      color: 'rgba(255,255,255,0.78)',
      fontSize: 12,
      fontWeight: '800',
      marginTop: 2,
    },
    screenTitle: {
      fontSize: 28,
      lineHeight: 34,
      fontWeight: '900',
      color: t.plum,
    },
    sectionHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
    },
    sectionTitle: {
      fontSize: 19,
      lineHeight: 24,
      fontWeight: '900',
      color: t.plum,
    },
    rowBetween: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
    },
    panel: {
      borderRadius: 8,
      padding: 16,
      backgroundColor: surface,
      borderWidth: 1,
      borderColor: border,
      gap: 12,
    },
    featureCard: {
      minHeight: 118,
      borderRadius: 8,
      padding: 14,
      backgroundColor: surface,
      borderWidth: 1,
      borderColor: border,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    featureIcon: {
      width: 58,
      height: 58,
      borderRadius: 8,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: accentSoft,
    },
    featureText: {
      flex: 1,
      minWidth: 0,
      gap: 3,
    },
    scheduleCard: {
      minHeight: 98,
      borderRadius: 8,
      padding: 12,
      backgroundColor: surface,
      borderWidth: 1,
      borderColor: border,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    scheduleCardDone: {
      opacity: 0.62,
    },
    doneToggle: {
      width: 36,
      height: 44,
      alignItems: 'center',
      justifyContent: 'center',
    },
    ideaIcon: {
      width: 46,
      height: 46,
      borderRadius: 8,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: surfaceSoft,
    },
    ideaIconLarge: {
      width: 54,
      height: 54,
      borderRadius: 8,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: accentSoft,
    },
    ideaEmoji: {
      fontSize: 24,
      lineHeight: 29,
    },
    ideaEmojiLarge: {
      fontSize: 27,
      lineHeight: 32,
    },
    cardText: {
      flex: 1,
      minWidth: 0,
      gap: 3,
    },
    eyebrow: {
      fontSize: 11,
      lineHeight: 15,
      fontWeight: '900',
      color: t.primaryDeep,
      textTransform: 'uppercase',
    },
    cardTitle: {
      fontSize: 16,
      lineHeight: 21,
      fontWeight: '900',
      color: t.plum,
      flexShrink: 1,
    },
    metaText: {
      fontSize: 12,
      lineHeight: 17,
      fontWeight: '700',
      color: t.plumLight,
      flexShrink: 1,
    },
    bodyText: {
      fontSize: 14,
      lineHeight: 20,
      color: t.plumLight,
      fontWeight: '700',
      flexShrink: 1,
    },
    textButton: {
      minHeight: 36,
      paddingHorizontal: 10,
      alignItems: 'center',
      justifyContent: 'center',
    },
    textButtonText: {
      color: t.primaryDeep,
      fontWeight: '900',
      fontSize: 13,
    },
    compactButton: {
      minHeight: 38,
      paddingHorizontal: 12,
      borderRadius: 8,
      backgroundColor: accentSoft,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    compactButtonText: {
      fontSize: 13,
      fontWeight: '900',
      color: t.primaryDeep,
    },
    primaryButton: {
      minHeight: 48,
      borderRadius: 8,
      paddingHorizontal: 16,
      backgroundColor: t.primaryDeep,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
    },
    addIdeaButton: {
      minHeight: 48,
      borderRadius: 8,
      paddingHorizontal: 16,
      backgroundColor: t.primaryDeep,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
    },
    doneButton: {
      minHeight: 48,
      borderRadius: 8,
      paddingHorizontal: 16,
      backgroundColor: '#2E7D5F',
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
    },
    primaryButtonText: {
      color: '#fff',
      fontSize: 15,
      fontWeight: '900',
    },
    secondaryButton: {
      minHeight: 48,
      borderRadius: 8,
      paddingHorizontal: 16,
      backgroundColor: surface,
      borderWidth: 1,
      borderColor: border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    secondaryButtonText: {
      color: t.plum,
      fontSize: 15,
      fontWeight: '900',
    },
    dangerButton: {
      minHeight: 48,
      borderRadius: 8,
      paddingHorizontal: 16,
      backgroundColor: surface,
      borderWidth: 1,
      borderColor: t.primaryDeep,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
    },
    dangerButtonText: {
      color: t.primaryDeep,
      fontSize: 15,
      fontWeight: '900',
    },
    disabledButton: {
      opacity: 0.35,
    },
    iconButton: {
      width: 44,
      height: 44,
      borderRadius: 8,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: surface,
      borderWidth: 1,
      borderColor: border,
    },
    smallIconButton: {
      width: 40,
      height: 40,
      borderRadius: 8,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: surfaceSoft,
    },
    field: {
      gap: 6,
    },
    fieldLabel: {
      fontSize: 12,
      lineHeight: 16,
      fontWeight: '900',
      color: t.plumLight,
      textTransform: 'uppercase',
    },
    input: {
      minHeight: 48,
      borderRadius: 8,
      paddingHorizontal: 12,
      paddingVertical: 11,
      color: t.plum,
      backgroundColor: surfaceSoft,
      borderWidth: 1,
      borderColor: border,
      fontSize: 16,
      fontWeight: '700',
    },
    textArea: {
      minHeight: 132,
      textAlignVertical: 'top',
    },
    textAreaSmall: {
      minHeight: 86,
      textAlignVertical: 'top',
    },
    segment: {
      minHeight: 46,
      padding: 4,
      borderRadius: 8,
      backgroundColor: surfaceSoft,
      flexDirection: 'row',
      gap: 4,
    },
    segmentButton: {
      flex: 1,
      borderRadius: 6,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 8,
      minHeight: 38,
    },
    segmentButtonActive: {
      backgroundColor: t.primaryDeep,
    },
    segmentText: {
      fontSize: 13,
      fontWeight: '900',
      color: t.plumLight,
    },
    segmentTextActive: {
      color: '#fff',
    },
    miniSegment: {
      minHeight: 34,
      padding: 3,
      borderRadius: 8,
      backgroundColor: surfaceSoft,
      flexDirection: 'row',
      gap: 3,
      flexShrink: 1,
    },
    miniSegmentButton: {
      minHeight: 28,
      borderRadius: 6,
      paddingHorizontal: 8,
      alignItems: 'center',
      justifyContent: 'center',
    },
    miniSegmentButtonActive: {
      backgroundColor: t.primaryDeep,
    },
    miniSegmentText: {
      fontSize: 11,
      fontWeight: '900',
      color: t.plumLight,
    },
    miniSegmentTextActive: {
      color: '#fff',
    },
    chip: {
      minHeight: 36,
      borderRadius: 8,
      paddingHorizontal: 11,
      paddingVertical: 8,
      backgroundColor: surfaceSoft,
      borderWidth: 1,
      borderColor: border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    chipActive: {
      backgroundColor: t.primaryDeep,
      borderColor: t.primaryDeep,
    },
    chipText: {
      fontSize: 13,
      fontWeight: '800',
      color: t.plum,
    },
    chipTextActive: {
      color: '#fff',
    },
    prefGroup: {
      gap: 8,
    },
    onboardingActions: {
      flexDirection: 'row',
      gap: 10,
    },
    planSection: {
      gap: 10,
    },
    emptyState: {
      minHeight: 96,
      borderRadius: 8,
      padding: 16,
      backgroundColor: surface,
      borderWidth: 1,
      borderColor: border,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    emptyStateCompact: {
      minHeight: 72,
    },
    emptyText: {
      flex: 1,
      minWidth: 0,
      gap: 2,
    },
    emptyTitle: {
      color: t.plum,
      fontSize: 15,
      fontWeight: '900',
    },
    searchBox: {
      minHeight: 48,
      borderRadius: 8,
      paddingHorizontal: 12,
      backgroundColor: surface,
      borderWidth: 1,
      borderColor: border,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    searchInput: {
      flex: 1,
      minWidth: 0,
      color: t.plum,
      fontSize: 16,
      fontWeight: '700',
      minHeight: 44,
    },
    ideaCard: {
      borderRadius: 8,
      padding: 12,
      backgroundColor: surface,
      borderWidth: 1,
      borderColor: border,
      flexDirection: 'row',
      gap: 12,
      alignItems: 'flex-start',
    },
    ideaContent: {
      flex: 1,
      minWidth: 0,
      gap: 6,
    },
    metaPills: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 6,
    },
    metaPill: {
      overflow: 'hidden',
      borderRadius: 999,
      paddingHorizontal: 9,
      paddingVertical: 5,
      backgroundColor: surfaceSoft,
      color: t.plumLight,
      fontSize: 11,
      fontWeight: '900',
    },
    memoryRow: {
      borderRadius: 8,
      padding: 12,
      backgroundColor: surfaceSoft,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    memoryText: {
      flex: 1,
      minWidth: 0,
    },
    pointsBadge: {
      borderRadius: 999,
      overflow: 'hidden',
      paddingHorizontal: 10,
      paddingVertical: 6,
      backgroundColor: accentSoft,
      color: t.primaryDeep,
      fontSize: 13,
      fontWeight: '900',
    },
    progressTrack: {
      height: 10,
      borderRadius: 999,
      overflow: 'hidden',
      backgroundColor: surfaceSoft,
    },
    progressFill: {
      height: '100%',
      borderRadius: 999,
      backgroundColor: t.primaryDeep,
    },
    settingsActions: {
      gap: 10,
      marginTop: 2,
    },
    tabBar: {
      position: 'absolute',
      left: 12,
      right: 12,
      bottom: Platform.OS === 'ios' ? 8 : 10,
      minHeight: 68,
      borderRadius: 8,
      padding: 6,
      backgroundColor: surface,
      borderWidth: 1,
      borderColor: border,
      flexDirection: 'row',
      gap: 4,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: isDark ? 0.25 : 0.12,
      shadowRadius: 18,
      elevation: 10,
    },
    tabItem: {
      flex: 1,
      minHeight: 56,
      borderRadius: 8,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 3,
    },
    tabItemActive: {
      backgroundColor: t.primaryDeep,
    },
    tabLabel: {
      fontSize: 10,
      fontWeight: '900',
      color: t.plumLight,
    },
    tabLabelActive: {
      color: '#fff',
    },
    modalBackdrop: {
      flex: 1,
      justifyContent: 'flex-end',
      backgroundColor: 'rgba(0,0,0,0.45)',
    },
    modalKeyboard: {
      justifyContent: 'flex-end',
    },
    modalSheet: {
      maxHeight: '88%',
      borderTopLeftRadius: 8,
      borderTopRightRadius: 8,
      padding: 18,
      paddingBottom: Platform.OS === 'ios' ? 30 : 18,
      backgroundColor: t.cream,
      gap: 12,
    },
    modalHeader: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: 12,
    },
    modalTitleWrap: {
      flex: 1,
      minWidth: 0,
      gap: 4,
    },
    modalTitle: {
      fontSize: 24,
      lineHeight: 29,
      fontWeight: '900',
      color: t.plum,
      flexShrink: 1,
    },
    checkRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 9,
      paddingVertical: 3,
    },
    checkText: {
      flex: 1,
      color: t.plum,
      fontSize: 14,
      lineHeight: 20,
      fontWeight: '700',
    },
  });

  return { ...styles, palette: t };
}
