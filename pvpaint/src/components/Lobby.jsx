import React from 'react'
import { Play, Scale, Trophy, ArrowRight } from 'lucide-react'
import Leaderboard from './Leaderboard.jsx'

export default function Lobby({ user, onUpdateUser, onQueue }) {
  const [name, setName] = React.useState(user?.name || '')

  const saveName = () => {
    if (!name.trim() || !user) return
    onUpdateUser({ name: name.trim() })
  }

  return (
    <div className="space-y-8">
      <div className="text-center">
        <div className="inline-flex items-center gap-2 px-4 py-1 rounded-full bg-slate-800 text-sm mb-3">
          <span className="text-pink-400">●</span> LIVE
        </div>
        <h1 className="text-5xl font-bold tracking-tighter">PvPaint</h1>
        <p className="text-xl text-slate-400 mt-2">Draw blind. 3 critics rate 0–10. Highest wins.<br />Climb the drawer ladder <span className="text-pink-400">and</span> the critic accuracy ladder.</p>
      </div>

      <div className="grid md:grid-cols-2 gap-6">
        {/* Name + Elos */}
        <div className="pvp-card p-6">
          <div className="text-sm text-slate-400 mb-2">YOUR NAME</div>
          <div className="flex gap-2">
            <input
              value={name}
              onChange={e => setName(e.target.value)}
              onBlur={saveName}
              onKeyDown={e => e.key === 'Enter' && saveName()}
              className="flex-1 bg-slate-900 border border-slate-700 rounded-xl px-4 py-3 text-lg font-medium focus:outline-none focus:border-pink-500"
            />
            <button onClick={saveName} className="px-5 rounded-xl bg-slate-800 hover:bg-slate-700">Save</button>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-3">
            <div className="bg-slate-900 rounded-2xl p-4">
              <div className="text-xs text-pink-400 tracking-widest">DRAWER ELO</div>
              <div className="text-4xl font-mono font-semibold mt-1">{user?.drawerElo}</div>
            </div>
            <div className="bg-slate-900 rounded-2xl p-4">
              <div className="text-xs text-blue-400 tracking-widest">CRITIC ELO</div>
              <div className="text-4xl font-mono font-semibold mt-1">{user?.criticElo}</div>
            </div>
          </div>
        </div>

        {/* Leaderboards */}
        <div className="pvp-card p-6">
          <div className="flex items-center gap-2 mb-3 text-sm text-slate-400"><Trophy className="w-4 h-4" /> LEADERBOARDS (live)</div>
          <Leaderboard />
        </div>
      </div>

      {/* Queue actions */}
      <div className="flex flex-col sm:flex-row gap-4 justify-center pt-2">
        <button
          onClick={() => onQueue('drawer')}
          className="group flex-1 sm:flex-none flex items-center justify-center gap-3 px-8 py-4 rounded-2xl bg-gradient-to-r from-pink-500 to-rose-500 text-lg font-semibold hover:brightness-105 active:brightness-95 transition shadow-lg shadow-pink-900/30"
        >
          <Play className="w-5 h-5" /> QUEUE AS DRAWER
          <ArrowRight className="w-5 h-5 group-active:translate-x-0.5 transition" />
        </button>

        <button
          onClick={() => onQueue('critic')}
          className="flex-1 sm:flex-none flex items-center justify-center gap-3 px-8 py-4 rounded-2xl bg-gradient-to-r from-blue-500 to-cyan-500 text-lg font-semibold hover:brightness-105 active:brightness-95 transition shadow-lg shadow-blue-900/30"
        >
          <Scale className="w-5 h-5" /> QUEUE AS CRITIC
        </button>
      </div>

      <div className="text-center text-xs text-slate-500">
        Real-time matchmaking • blind draws • 3 human critics decide every match
      </div>
    </div>
  )
}
