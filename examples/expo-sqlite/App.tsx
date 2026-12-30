import { StatusBar } from 'expo-status-bar';
import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import { useEffect, useRef, useState } from 'react';
import { Button, FlatList, SafeAreaView, StyleSheet, Text, View } from 'react-native';
import type { Progress, Status, SyncEngine } from 'the-engine';
import { createEngine, demoServer, saveTimings } from './sync';

type Todo = { id: string; title: string; done: number };

export default function App() {
  const [status, setStatus] = useState<Status>('idle');
  const [progress, setProgress] = useState<Progress>({ synced: 0 });
  const [todos, setTodos] = useState<Todo[]>([]);
  const engineRef = useRef<SyncEngine | null>(null);
  const dbRef = useRef<SQLiteDatabase | null>(null);

  useEffect(() => {
    let cancelled = false;
    const offs: Array<() => void> = [];
    (async () => {
      const db = await openDatabaseAsync('sync0-example.db');
      dbRef.current = db;
      const engine = await createEngine(db);
      engineRef.current = engine;
      const reload = async () =>
        setTodos(await db.getAllAsync<Todo>('SELECT id, title, done FROM todos ORDER BY id DESC LIMIT 50'));
      offs.push(engine.on('status', (e) => e.collection === undefined && setStatus(e.status)));
      offs.push(engine.on('progress', (p) => setProgress(p)));
      // Screens re-read local data after each committed page.
      offs.push(engine.on('change', () => void reload()));
      if (cancelled) return;
      await engine.start({ userId: 'demo' });
      await reload();
    })();
    return () => {
      cancelled = true;
      offs.forEach((off) => off());
      void engineRef.current?.stop();
    };
  }, []);

  const avgSave = saveTimings.length ? saveTimings.reduce((a, b) => a + b, 0) / saveTimings.length : 0;

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.header}>
        <Text style={styles.title}>sync0 example</Text>
        <Text>Status: {status}</Text>
        <Text>
          Synced {progress.synced}
          {progress.total !== undefined ? ` of ${progress.total}` : ''} · backfill {progress.backfillDone ? 'done' : 'running'}
        </Text>
        <Text>Average page save: {avgSave.toFixed(1)} ms over {saveTimings.length} pages</Text>
        <View style={styles.row}>
          <Button title="Sync now" onPress={() => void engineRef.current?.sync()} />
          <Button
            title="Edit on server"
            onPress={() => {
              const id = `t${String(Math.floor(Math.random() * 2000)).padStart(5, '0')}`;
              demoServer.edit(id, { title: `Edited ${new Date().toLocaleTimeString()}` });
            }}
          />
          <Button title="Log out" onPress={() => void engineRef.current?.stop({ clear: true })} />
        </View>
      </View>
      <FlatList data={todos} keyExtractor={(t) => t.id} renderItem={({ item }) => <Text style={styles.item}>{item.title}</Text>} />
      <StatusBar style="auto" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingTop: 48 },
  header: { paddingHorizontal: 16, gap: 4, paddingBottom: 12 },
  title: { fontSize: 20, fontWeight: '600' },
  row: { flexDirection: 'row', gap: 8, marginTop: 8 },
  item: { paddingHorizontal: 16, paddingVertical: 6 },
});
