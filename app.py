#!/usr/bin/env python3
"""Native Oberfläche. Instagram-Zugangsdaten werden hier niemals abgefragt."""
import json
import os
from pathlib import Path
import queue
import re
import shutil
import subprocess
import sys
import threading
from datetime import datetime, timezone
import tkinter as tk
from tkinter import ttk, filedialog, messagebox, simpledialog

BASE = Path(__file__).resolve().parent


STATUS_LABELS = {
    'bereit': 'Ready',
    'gefolgt': 'Following',
    'angefragt': 'Requested',
    'bereits gefolgt / angefragt': 'Already following / requested',
    'wird geprüft': 'Checking',
    'unklar – im Profil prüfen': 'Unclear – check profile',
    'zurückgestellt – manuell prüfen': 'Pending – profile not recognized',
    'übersprungen – Profilfilter': 'Skipped – profile filter',
}


def status_label(status):
    return STATUS_LABELS.get(status, status)


class App:
    def __init__(self, root):
        self.root = root
        self.demo = '--demo' in sys.argv
        root.title('Follow Assistant · Demo' if self.demo else 'Follow Assistant')
        root.geometry('1080x920')
        root.minsize(960, 820)
        root.configure(background='#0F1713')
        self.events = queue.Queue()
        self.requests = {}
        self.sequence = 0
        self.process = None
        self.history = {}
        self.busy = False
        self.platform = tk.StringVar(value='instagram')
        self.active_platform = 'instagram'
        self.source = tk.StringVar(value='')
        self.list_kind = tk.StringVar(value='following')
        self.target = tk.StringVar(value='')
        self.limit = tk.StringVar(value='10')
        self.delay = tk.StringVar(value='15')
        self.max_followers = tk.StringVar(value='1000')
        self.metrics_summary = tk.StringVar(value='Follow-back stats: not measured yet')
        self.metrics_window = None
        self.metrics_table = None
        self.loaded_source = None
        self.loaded_kind = None
        self.status = tk.StringVar(value='Choose a source profile and your account to get started.')
        self.identity = tk.StringVar(value='Target account not verified')
        self.count = tk.StringVar(value='No profiles loaded')
        bg, surface, field = '#0F1713', '#17231C', '#101B15'
        ink, muted, accent, border = '#EFF2E9', '#96A79B', '#B8E8A2', '#304438'
        style = ttk.Style()
        style.theme_use('clam')
        style.configure('.', font=('Helvetica', 12), background=bg, foreground=ink)
        style.configure('TFrame', background=bg)
        style.configure('Surface.TFrame', background=surface)
        style.configure('Card.TFrame', background=surface, bordercolor=border, relief='solid', borderwidth=1)
        style.configure('TLabel', background=bg, foreground=ink)
        style.configure('Muted.TLabel', background=bg, foreground=muted)
        style.configure('Card.TLabel', background=surface, foreground=ink)
        style.configure('Muted.Card.TLabel', background=surface, foreground=muted, font=('Helvetica', 11))
        style.configure('Section.TLabel', background=surface, foreground=muted, font=('Helvetica', 10, 'bold'))
        style.configure('Title.TLabel', background=bg, foreground=ink, font=('Helvetica', 25, 'bold'))
        style.configure('Badge.TLabel', background='#253B2B', foreground=accent, padding=(10, 6), font=('Helvetica', 10, 'bold'))
        style.configure('TButton', padding=(13, 8), background='#273B2E', foreground=ink, borderwidth=1, bordercolor=border, lightcolor=border, darkcolor=border, relief='flat', focuscolor=accent)
        style.map('TButton', background=[('disabled', '#1C2A21'), ('active', '#354E3B')], foreground=[('disabled', '#697D6F')], bordercolor=[('focus', accent)])
        style.configure('Start.TButton', background=accent, foreground='#132017', bordercolor=accent, lightcolor=accent, darkcolor=accent, font=('Helvetica', 12, 'bold'), padding=(19, 9))
        style.map('Start.TButton', background=[('disabled', '#344B39'), ('active', '#CFF4BE')], foreground=[('disabled', '#84988A')], bordercolor=[('disabled', '#344B39'), ('active', '#CFF4BE')])
        style.configure('Quiet.TButton', background=surface, bordercolor=border, lightcolor=border, darkcolor=border, foreground=muted, padding=(11, 6))
        style.configure('TEntry', fieldbackground=field, foreground=ink, padding=(10, 9), bordercolor=border, lightcolor=field, darkcolor=field, insertcolor=accent)
        style.map('TEntry', bordercolor=[('focus', accent)], foreground=[('disabled', '#738779')])
        style.configure('TCombobox', fieldbackground=field, foreground=ink, background='#273B2E', arrowcolor=muted, padding=(10, 9), bordercolor=border, lightcolor=field, darkcolor=field)
        style.map('TCombobox', fieldbackground=[('!disabled', field)], foreground=[('disabled', '#738779'), ('!disabled', ink)], bordercolor=[('focus', accent)])
        root.option_add('*TCombobox*Listbox.background', surface)
        root.option_add('*TCombobox*Listbox.foreground', ink)
        root.option_add('*TCombobox*Listbox.selectBackground', '#354E3B')
        style.configure('TRadiobutton', background=surface, foreground=muted, font=('Helvetica', 11))
        style.map('TRadiobutton', background=[('active', surface)], foreground=[('selected', ink), ('disabled', '#697D6F')])
        style.layout('Platform.TRadiobutton', [('Radiobutton.padding', {'sticky':'nswe','children':[('Radiobutton.focus', {'sticky':'nswe','children':[('Radiobutton.label', {'sticky':'nswe'})]})]})])
        style.configure('Platform.TRadiobutton', background=bg, foreground=muted, padding=(19, 9), font=('Helvetica', 12, 'bold'), focuscolor=accent)
        style.map('Platform.TRadiobutton', background=[('selected', '#2C4432'), ('active', '#213128')], foreground=[('selected', accent), ('disabled', '#697D6F')])
        style.configure('Treeview', background=surface, fieldbackground=surface, foreground=ink, rowheight=34, borderwidth=0)
        style.map('Treeview', background=[('selected', '#2D4634')], foreground=[('selected', '#F3F7EE')])
        style.configure('Treeview.Heading', background='#202F25', foreground=muted, padding=(10, 9), font=('Helvetica', 10, 'bold'), borderwidth=0, relief='flat')
        style.configure('Vertical.TScrollbar', background='#344A3B', troughcolor=surface, borderwidth=0, arrowcolor=muted, arrowsize=11)
        main = ttk.Frame(root, padding=22)
        main.pack(fill='both', expand=True)
        header = ttk.Frame(main)
        header.pack(fill='x', pady=(0, 14))
        icon_path = BASE / 'assets' / 'icon-48.png'
        if icon_path.exists():
            self.brand_icon = tk.PhotoImage(file=str(icon_path))
            ttk.Label(header, image=self.brand_icon).pack(side='left', padx=(0, 12))
            try:
                self.dock_icon = tk.PhotoImage(file=str(BASE / 'assets' / 'icon-128.png'))
                root.iconphoto(True, self.dock_icon)
            except tk.TclError:
                pass
        brand = ttk.Frame(header)
        brand.pack(side='left')
        ttk.Label(brand, text='Follow Assistant', style='Title.TLabel').pack(anchor='w')
        ttk.Label(brand, text='Review profiles. Follow selected accounts. Track follow-backs.', style='Muted.TLabel').pack(anchor='w', pady=(3, 0))
        ttk.Label(header, text='DEMO DATA' if self.demo else 'LOCAL DATA', style='Badge.TLabel').pack(side='right')
        platforms = ttk.Frame(main)
        platforms.pack(fill='x', pady=(0, 14))
        self.platform_controls = []
        for label, value in [('Instagram', 'instagram'), ('TikTok', 'tiktok'), ('YouTube', 'youtube')]:
            radio = ttk.Radiobutton(platforms, text=label, value=value, variable=self.platform, command=self.switch_platform, style='Platform.TRadiobutton')
            radio.pack(side='left', padx=(0, 6))
            self.platform_controls.append(radio)
        connection = ttk.Frame(main, style='Card.TFrame', padding=14)
        connection.pack(fill='x', pady=(0, 12))
        ttk.Label(connection, text='01  CONNECTION & SOURCE', style='Section.TLabel').pack(anchor='w', pady=(0, 10))
        accounts = ttk.Frame(connection, style='Surface.TFrame')
        accounts.pack(fill='x')
        accounts.columnconfigure(0, weight=1)
        accounts.columnconfigure(1, weight=1)
        ttk.Label(accounts, text='Source profile', style='Muted.Card.TLabel').grid(row=0, column=0, sticky='w')
        ttk.Label(accounts, text='Your account', style='Muted.Card.TLabel').grid(row=0, column=1, sticky='w', padx=(16, 0))
        self.source_entry = ttk.Combobox(accounts, textvariable=self.source, values=())
        self.target_entry = ttk.Entry(accounts, textvariable=self.target)
        self.source_entry.grid(row=1, column=0, sticky='ew', pady=(4, 0))
        self.source_entry.bind('<<ComboboxSelected>>', self.load_source_cache)
        self.target_entry.grid(row=1, column=1, sticky='ew', padx=(16, 0), pady=(4, 0))
        list_options = ttk.Frame(connection, style='Surface.TFrame')
        list_options.pack(fill='x', pady=(10, 10))
        ttk.Label(list_options, text='Read', style='Muted.Card.TLabel').pack(side='left', padx=(0, 12))
        self.list_kind_controls = []
        for label, value in [('Following · accounts they follow', 'following'), ('Followers · accounts following them', 'followers')]:
            radio = ttk.Radiobutton(list_options, text=label, value=value, variable=self.list_kind)
            radio.pack(side='left', padx=(0, 20))
            self.list_kind_controls.append(radio)
        controls = ttk.Frame(connection, style='Surface.TFrame')
        controls.pack(fill='x')
        self.controls = []
        for label, action in [('Open Instagram', lambda: self.request('open', self.accounts())), ('Verify account', lambda: self.request('verify', self.accounts())), ('Read profile list', lambda: self.request('collect', self.accounts())), ('Import file', self.import_file)]:
            button = ttk.Button(controls, text=label, command=action)
            button.pack(side='left', padx=(0, 7))
            self.controls.append(button)
        self.open_button = self.controls[0]
        self.youtube_setup = ttk.Button(controls, text='YouTube setup', command=self.configure_youtube)
        self.controls.append(self.youtube_setup)
        ttk.Label(connection, textvariable=self.identity, style='Muted.Card.TLabel').pack(anchor='w', pady=(9, 0))
        list_card = ttk.Frame(main, style='Card.TFrame', padding=12)
        list_card.pack(fill='both', expand=True, pady=(0, 12))
        list_title = ttk.Frame(list_card, style='Surface.TFrame')
        list_title.pack(fill='x', pady=(0, 9))
        ttk.Label(list_title, text='02  PROFILE LIST', style='Section.TLabel').pack(side='left')
        ttk.Label(list_title, textvariable=self.count, style='Muted.Card.TLabel').pack(side='right')
        table = ttk.Frame(list_card, style='Surface.TFrame')
        table.pack(fill='both', expand=True)
        self.tree = ttk.Treeview(table, columns=('username', 'status'), show='headings', selectmode='extended', height=3)
        self.tree.heading('username', text='PROFILE')
        self.tree.heading('status', text='STATUS FOR YOUR ACCOUNT')
        self.tree.column('username', width=390)
        self.tree.column('status', width=490)
        self.tree.tag_configure('even', background=surface)
        self.tree.tag_configure('odd', background='#1B2920')
        scrollbar = ttk.Scrollbar(table, orient='vertical', command=self.tree.yview)
        self.tree.configure(yscrollcommand=scrollbar.set)
        self.tree.pack(side='left', fill='both', expand=True)
        scrollbar.pack(side='right', fill='y')
        self.tree.bind('<<TreeviewSelect>>', lambda e: self.update_count())
        self.tree.bind('<Double-1>', self.open_selected)
        selection = ttk.Frame(list_card, style='Surface.TFrame')
        selection.pack(fill='x', pady=(9, 0))
        self.clear_list = ttk.Button(selection, text='Clear list', command=self.clear_profiles, style='Quiet.TButton')
        self.clear_list.pack(side='left')
        self.controls.append(self.clear_list)
        ttk.Button(selection, text='Select all', command=lambda: self.tree.selection_set(self.tree.get_children()), style='Quiet.TButton').pack(side='right')
        ttk.Button(selection, text='Select none', command=lambda: self.tree.selection_remove(self.tree.selection()), style='Quiet.TButton').pack(side='right', padx=7)
        run_panel = ttk.Frame(main, style='Card.TFrame', padding=14)
        run_panel.pack(fill='x', pady=(0, 10))
        ttk.Label(run_panel, text='03  RUN CONTROLS', style='Section.TLabel').pack(anchor='w', pady=(0, 9))
        self.audience_options = ttk.Frame(run_panel, style='Surface.TFrame')
        self.audience_options.pack(fill='x', pady=(0, 8))
        ttk.Label(self.audience_options, text='Maximum followers', style='Muted.Card.TLabel').pack(side='left')
        self.max_followers_entry = ttk.Entry(self.audience_options, textvariable=self.max_followers, width=7)
        self.max_followers_entry.pack(side='left', padx=(10, 15))
        ttk.Label(self.audience_options, text='Verified and unreadable profiles are skipped', style='Muted.Card.TLabel').pack(side='left')
        self.stats_bar = ttk.Frame(run_panel, style='Surface.TFrame')
        self.stats_bar.pack(fill='x', pady=(0, 10))
        self.metrics_button = ttk.Button(self.stats_bar, text='Follow-back stats…', command=self.open_metrics, style='Quiet.TButton')
        self.metrics_button.pack(side='left')
        self.controls.append(self.metrics_button)
        ttk.Label(self.stats_bar, textvariable=self.metrics_summary, style='Muted.Card.TLabel', wraplength=700).pack(side='left', padx=12)
        self.run_options = ttk.Frame(run_panel, style='Surface.TFrame')
        self.run_options.pack(fill='x')
        ttk.Label(self.run_options, text='Profiles per run', style='Muted.Card.TLabel').pack(side='left')
        self.limit_entry = ttk.Entry(self.run_options, textvariable=self.limit, width=5)
        self.limit_entry.pack(side='left', padx=(8, 17))
        ttk.Label(self.run_options, text='Pause (seconds)', style='Muted.Card.TLabel').pack(side='left')
        self.delay_entry = ttk.Entry(self.run_options, textvariable=self.delay, width=5)
        self.delay_entry.pack(side='left', padx=8)
        self.start = ttk.Button(self.run_options, text='Preview only' if self.demo else 'Follow selected profiles', style='Start.TButton', command=self.run)
        self.start.pack(side='right')
        self.stop = ttk.Button(self.run_options, text='Stop', command=lambda: self.request('stop', busy=False), state='disabled', style='Quiet.TButton')
        self.stop.pack(side='right', padx=8)
        ttk.Label(main, textvariable=self.status, wraplength=1000).pack(anchor='w', pady=(0, 5))
        ttk.Label(main, text='Double-click a profile to review it. Pending profiles are checked again on the next run.', style='Muted.TLabel').pack(anchor='w')
        self.target.trace_add('write', self.target_changed)
        root.protocol('WM_DELETE_WINDOW', self.close)
        self.restore_profiles()
        self.restore_history()
        self.source_entry.configure(values=self.saved_sources())
        if self.demo:
            for button in self.controls[:4]:
                button.configure(state='disabled')
            self.metrics_summary.set('Demo preview · example data only')
        root.after(100, self.poll)

    def saved_sources(self):
        if self.demo:
            return ['sample_collective', 'sample_publication', 'sample_studio']
        try:
            filename = self.data_directory() / 'source-lists.json'
            lists = json.loads(filename.read_text(encoding='utf-8')) if filename.exists() else {}
            return sorted({entry['source'] for entry in lists.values() if isinstance(entry, dict) and isinstance(entry.get('source'), str)})
        except (OSError, ValueError, TypeError):
            return []

    def data_directory(self):
        if self.demo:
            return BASE / '.preview'
        directory = BASE / '.local'
        return directory / self.platform.get() if self.platform.get() != 'instagram' else directory

    def switch_platform(self):
        if self.busy:
            self.platform.set(self.active_platform)
            return
        selected = self.platform.get()
        self.platform.set(self.active_platform)
        if not self.save_profiles():
            self.platform.set(self.active_platform)
            return
        self.platform.set(selected)
        self.active_platform = selected
        self.source_entry.configure(values=())
        self.max_followers.set('1000')
        if selected == 'instagram':
            self.audience_options.pack(fill='x', pady=(0, 10), before=self.run_options)
            self.stats_bar.pack(fill='x', pady=(0, 8), before=self.run_options)
        else:
            self.audience_options.pack_forget()
            self.stats_bar.pack_forget()
        self.history = {}
        self.source.set('')
        self.target.set('')
        self.list_kind.set('followers' if selected == 'tiktok' else 'following')
        self.show_profiles([])
        self.identity.set('Target account not verified')
        self.open_button.configure(text='Connect YouTube' if selected == 'youtube' else 'Open TikTok' if selected == 'tiktok' else 'Open Instagram')
        self.start.configure(text='Preview only' if self.demo else 'Subscribe to selected channels' if selected == 'youtube' else 'Follow selected profiles')
        self.list_kind_controls[0].configure(text='Subscriptions · channels they subscribe to' if selected == 'youtube' else 'Following · accounts they follow')
        self.list_kind_controls[1].configure(text='Subscribers · your channel only' if selected == 'youtube' else 'Followers · accounts following them')
        if selected == 'youtube':
            self.youtube_setup.pack(side='left', padx=(0, 8))
        else:
            self.youtube_setup.pack_forget()
        self.status.set('Open the browser and sign in as the target account.')
        self.restore_profiles()
        self.restore_history()
        self.source_entry.configure(values=self.saved_sources())
        if self.demo:
            for button in self.controls[:4]:
                button.configure(state='disabled')

    def accounts(self):
        return {'source': self.source.get().strip(), 'target': self.target.get().strip(), 'list_kind': self.list_kind.get(), 'platform': self.platform.get()}

    def target_changed(self, *_):
        self.identity.set('Target account not verified')
        self.metrics_summary.set('Follow-back stats: refresh for this target account')
        if self.metrics_table and self.metrics_table.winfo_exists():
            self.metrics_table.delete(*self.metrics_table.get_children())
        self.refresh_history()

    def worker(self):
        if self.demo:
            raise RuntimeError('Demo mode cannot start a platform worker.')
        if self.process and self.process.poll() is None:
            return self.process
        node = shutil.which('node')
        if not node:
            raise RuntimeError('Node.js is missing. Install Node.js and run npm install in this app folder.')
        self.process = subprocess.Popen([node, str(BASE / 'worker.cjs')], cwd=BASE, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, bufsize=1)
        def reader(stream, errors=False):
            for line in stream:
                if errors:
                    self.events.put({'type': 'diagnostic', 'message': line.strip()})
                else:
                    try:
                        self.events.put(json.loads(line))
                    except json.JSONDecodeError:
                        pass
            if not errors:
                self.events.put({'type': 'exit'})
        threading.Thread(target=reader, args=(self.process.stdout,), daemon=True).start()
        threading.Thread(target=reader, args=(self.process.stderr, True), daemon=True).start()
        return self.process

    def set_busy(self, value):
        self.busy = value
        for widget in self.controls + self.list_kind_controls + self.platform_controls + [self.start, self.source_entry, self.target_entry, self.limit_entry, self.delay_entry, self.max_followers_entry]:
            widget.configure(state='disabled' if value else 'normal')
        self.stop.configure(state='normal' if value else 'disabled')

    def request(self, action, payload=None, busy=True):
        if self.demo:
            if action == 'stats':
                row=dict(source='Example source',confirmed=40,checked=40,pending=0,mutual=8,newAfterFollow=6,alreadyFollower=2,unknownSince=0,overlapRate=20.0,newAfterFollowRate=15.0)
                self.show_metrics(dict(target='your_profile',snapshotAt='Example snapshot · DEMO',total=dict(row,source='All sources (DEMO)'),sources=[row]))
            self.status.set('DEMO DATA · Preview only. No accounts are accessed and no follows are sent.')
            return
        if busy and self.busy:
            return
        try:
            process = self.worker()
            self.sequence += 1
            self.requests[self.sequence] = (action, busy)
            process.stdin.write(json.dumps({'id': self.sequence, 'action': action, 'payload': payload or {}}) + '\n')
            process.stdin.flush()
            if busy:
                self.set_busy(True)
                self.status.set({'open': f'Opening {self.platform.get().title()} …', 'collect': f'Reading {self.list_kind.get()} list …', 'run': 'Processing selected profiles …', 'verify': 'Verifying target account …', 'import': 'Reading file …'}.get(action, 'Loading …'))
        except Exception as error:
            self.set_busy(False)
            messagebox.showerror('Could not start app', str(error))

    def configure_youtube(self):
        if self.demo:
            return
        if self.platform.get() != 'youtube' or self.busy:
            return
        filename = filedialog.askopenfilename(title='Choose Google OAuth Desktop client JSON', filetypes=[('Google OAuth client', '*.json')])
        if filename:
            try:
                self.request('configure', dict(self.accounts(), text=Path(filename).read_text(encoding='utf-8-sig')))
            except OSError as error:
                messagebox.showerror('YouTube setup', str(error))

    def import_file(self):
        if self.demo:
            return
        filename = filedialog.askopenfilename(title='Choose followers/following JSON or a text file', filetypes=[('Profile lists', '*.json *.txt *.csv'), ('All files', '*')])
        if filename:
            try:
                text = Path(filename).read_text(encoding='utf-8-sig')
                if Path(filename).name.startswith('followers'):
                    self.list_kind.set('followers')
                elif Path(filename).name == 'following.json':
                    self.list_kind.set('following')
                self.request('import', dict(self.accounts(), text=text))
            except Exception as error:
                messagebox.showerror('Import failed', str(error))

    def run(self):
        if self.demo:
            self.status.set('DEMO DATA · Preview only. No follows are sent.')
            return
        try:
            names = [self.tree.item(i, 'values')[0].lstrip('@') for i in self.tree.selection()]
            if not names:
                raise ValueError('Load and select profiles first.')
            if self.loaded_source != self.source.get().strip().lstrip('@').lower() or self.loaded_kind != self.list_kind.get():
                raise ValueError('Read or import the list for the selected source and direction first.')
            payload = dict(self.accounts(), profiles=names, limit=int(self.limit.get()), delay=float(self.delay.get()))
            if self.platform.get() == 'instagram':
                payload['max_followers'] = int(self.max_followers.get())
                if payload['max_followers'] < 1:
                    raise ValueError('Maximum followers must be a positive whole number.')
            self.save_profiles()
            self.request('run', payload)
        except ValueError as error:
            messagebox.showerror('Check selection', str(error))

    def open_metrics(self):
        if self.platform.get() != 'instagram' or self.busy:
            return
        if self.metrics_window and self.metrics_window.winfo_exists():
            self.metrics_window.lift()
        else:
            window = tk.Toplevel(self.root)
            self.metrics_window = window
            window.title('Follow Assistant · Follow-back stats' + (' · DEMO DATA' if self.demo else ''))
            window.geometry('1050x460')
            window.configure(background='#0F1713')
            ttk.Label(window, text='Compare confirmed follows / requests with your own full follower export.', wraplength=1000).pack(anchor='w', padx=16, pady=12)
            ttk.Label(window, text='Follows back now = current overlap. New after follow = follower timestamp later than our confirmed action.\nBoth percentages use confirmed actions checked by the export date. This shows an observed result, not proof that the action caused it.\nOlder history without a source stays unassigned. Recent actions need time before judging a source.', wraplength=1000).pack(anchor='w', padx=16)
            columns=('source', 'confirmed', 'checked', 'mutual', 'new', 'unknown')
            self.metrics_table = ttk.Treeview(window, columns=columns, show='headings', height=7)
            for column, label, width in [('source','Source',240),('confirmed','Confirmed actions',130),('checked','Checked by export',140),('mutual','Follows back now',160),('new','New after follow',160),('unknown','Unknown timing',120)]:
                self.metrics_table.heading(column, text=label)
                self.metrics_table.column(column, width=width)
            self.metrics_table.pack(fill='both', expand=True, padx=16, pady=12)
            ttk.Label(window, textvariable=self.metrics_summary, wraplength=1000).pack(anchor='w', padx=16)
            buttons=ttk.Frame(window)
            buttons.pack(fill='x', padx=16, pady=12)
            ttk.Button(buttons, text='Import own follower export…', command=self.import_metrics).pack(side='left')
            ttk.Button(buttons, text='Refresh', command=lambda: self.request('stats', self.accounts())).pack(side='left', padx=8)
        self.request('stats', self.accounts())

    def import_metrics(self):
        if self.demo:
            self.status.set('DEMO DATA · Import is disabled in the preview.')
            return
        if self.platform.get() != 'instagram' or self.busy:
            return
        filenames=filedialog.askopenfilenames(title=f'All followers_*.json files for @{self.target.get()}', filetypes=[('Follower exports', 'followers*.json')])
        if not filenames:
            return
        snapshot_at=simpledialog.askstring('Export creation time', 'When was this export created? Enter UTC date and time (YYYY-MM-DDTHH:MM:SSZ).\nUse the actual creation time. An old export cannot measure newer actions.', initialvalue=datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'), parent=self.metrics_window)
        if not snapshot_at:
            return
        if not messagebox.askyesno('Confirm follower snapshot', f'Are these ALL follower JSON files from a full export of @{self.target.get()}, without a limited date range?\n\nThis updates statistics only. It does not load candidates or send follows.', parent=self.metrics_window):
            return
        try:
            self.request('import_stats', dict(self.accounts(), texts=[Path(name).read_text(encoding='utf-8-sig') for name in filenames], snapshot_at=snapshot_at))
        except OSError as error:
            messagebox.showerror('Could not read export', str(error))

    def show_metrics(self, result):
        total=result['total']
        def rate(n, denominator, percent):
            return f'{n}/{denominator} ({percent:.1f}%)' if percent is not None else 'Not measured'
        overlap=rate(total['mutual'],total['checked'],total['overlapRate'])
        self.metrics_summary.set(f'@{result["target"]} · follows back now: {overlap} · {total["pending"]} not measured' + (f' · export: {result["snapshotAt"]}' if result['snapshotAt'] else ' · import own follower export'))
        if self.metrics_table and self.metrics_table.winfo_exists():
            self.metrics_table.delete(*self.metrics_table.get_children())
            for row in [total]+result['sources']:
                self.metrics_table.insert('', 'end', values=(row['source'],row['confirmed'],row['checked'],rate(row['mutual'],row['checked'],row['overlapRate']),rate(row['newAfterFollow'],row['checked'],row['newAfterFollowRate']),row['unknownSince']))

    def update_count(self):
        self.count.set(f'{len(self.tree.get_children())} profiles · {len(self.tree.selection())} selected')

    def load_source_cache(self, event=None):
        if self.demo:
            self.restore_profiles()
            self.restore_history()
            return
        if self.busy:
            return
        try:
            filename=self.data_directory() / 'source-lists.json'
            data=json.loads(filename.read_text(encoding='utf-8')) if filename.exists() else {}
            key=f'{self.source.get().strip()}/{self.list_kind.get()}'
            saved=data.get(key)
            if saved and isinstance(saved.get('profiles'), list):
                self.show_profiles(saved['profiles'])
                self.save_profiles()
                self.status.set(f'Cached source list loaded ({saved.get("capturedAt", "unknown date")}). This list may be incomplete. Read the profile again to update it.')
            else:
                self.show_profiles([])
                self.status.set('No saved list for this source. Click Read profile list.')
        except (OSError, ValueError, TypeError) as error:
            self.show_profiles([])
            self.status.set(f'Could not load source list: {error}')

    def show_profiles(self, names):
        self.loaded_source = self.source.get().strip().lstrip('@').lower()
        self.loaded_kind = self.list_kind.get()
        self.tree.delete(*self.tree.get_children())
        for index, name in enumerate(dict.fromkeys(names)):
            if not isinstance(name, str) or not re.fullmatch(r'(?:UC[A-Za-z0-9_-]{22}|[\w.·-]{3,30})' if self.platform.get() == 'youtube' else r'[a-z0-9._]{1,30}', name):
                continue
            self.tree.insert('', 'end', iid=name, values=(name if self.platform.get() == 'youtube' else f'@{name}', status_label('bereit')), tags=('odd' if index % 2 else 'even',))
        self.tree.selection_set(self.tree.get_children())
        self.refresh_history()
        self.update_count()

    def clear_profiles(self):
        if self.busy:
            return
        if not self.save_profiles([]):
            return
        self.show_profiles([])
        self.status.set('Profile list cleared. History of previously processed accounts has been kept.')

    def save_profiles(self, profiles=None):
        if self.demo:
            return True
        try:
            directory = self.data_directory()
            directory.mkdir(mode=0o700, exist_ok=True)
            data = dict(self.accounts(), profiles=list(self.tree.get_children()) if profiles is None else profiles, limit=self.limit.get(), delay=self.delay.get())
            if self.platform.get() == 'instagram':
                data['max_followers'] = self.max_followers.get()
            temporary = directory / 'profiles.json.tmp'
            temporary.write_text(json.dumps(data), encoding='utf-8')
            temporary.chmod(0o600)
            temporary.replace(directory / 'profiles.json')
            return True
        except OSError as error:
            self.status.set(f'Could not save the list for the next launch: {error}')
            return False

    def restore_profiles(self):
        if self.demo:
            self.source.set('sample_collective')
            self.target.set('your_profile')
            self.list_kind.set('followers')
            self.limit.set('20')
            self.delay.set('15')
            self.show_profiles(['demo_alex', 'demo_jules', 'demo_studio', 'demo_morgan', 'demo_sam', 'demo_river', 'demo_casey', 'demo_taylor'])
            return
        try:
            filename = self.data_directory() / 'profiles.json'
            if not filename.exists():
                return
            data = json.loads(filename.read_text(encoding='utf-8'))
            if not isinstance(data.get('profiles'), list):
                return
            for key, variable in [('source', self.source), ('target', self.target)]:
                value = data.get(key)
                if isinstance(value, str) and re.fullmatch(r'(?:UC[A-Za-z0-9_-]{22}|@?[\w.·-]{3,30})' if self.platform.get() == 'youtube' else r'[a-zA-Z0-9._]{1,30}', value):
                    variable.set(value)
            if data.get('list_kind') in ('following', 'followers'):
                self.list_kind.set(data['list_kind'])
            self.show_profiles(data['profiles'])
            if 1 <= int(data.get('limit', 10)) <= 500:
                self.limit.set(str(data.get('limit', 10)))
            if 5 <= float(data.get('delay', 15)) <= 3600:
                self.delay.set(str(data.get('delay', 15)))
            if self.platform.get() == 'instagram' and int(data.get('max_followers', 1000)) > 0:
                self.max_followers.set(str(data.get('max_followers', 1000)))
            self.status.set('Saved profile list loaded. Open the browser and verify the target account first.' if self.tree.get_children() else 'No profile list loaded. Read a list or import a file.')
        except (OSError, ValueError, TypeError):
            self.status.set('Could not load the saved list. Read or import it again.')

    def restore_history(self):
        if self.demo:
            self.history={f'your_profile/{name}':{'status':status} for name,status in [('demo_alex','gefolgt'),('demo_jules','angefragt'),('demo_studio','übersprungen – Profilfilter')]}
            self.refresh_history()
            self.identity.set('Demo workspace · no account connected')
            self.status.set('DEMO DATA · Example profiles for preview. No accounts are accessed and no follows are sent.')
            return
        filename = self.data_directory() / 'history.json'
        try:
            self.history = json.loads(filename.read_text(encoding='utf-8')) if filename.exists() else {}
            if not isinstance(self.history, dict) or any(not isinstance(value, dict) for value in self.history.values()):
                raise ValueError('Invalid history format')
        except (OSError, ValueError, TypeError) as error:
            self.history = {}
            self.status.set(f'Could not load history: {error}')
            for item in self.tree.get_children():
                name = self.tree.item(item, 'values')[0]
                self.tree.item(item, values=(name, 'History unavailable'))
            return
        self.refresh_history()

    def refresh_history(self):
        target = self.target.get().strip().lstrip('@')
        if not (self.platform.get() == 'youtube' and re.fullmatch(r'UC[A-Za-z0-9_-]{22}', target)):
            target = target.lower()
        for item in self.tree.get_children():
            name = self.tree.item(item, 'values')[0].lstrip('@')
            status = self.history.get(f'{target}/{name}', {}).get('status', 'bereit')
            self.tree.item(item, values=(name if self.platform.get() == 'youtube' else f'@{name}', 'Subscribed' if self.platform.get() == 'youtube' and status in ('gefolgt', 'bereits gefolgt / angefragt') else status_label(status)))

    def open_selected(self, event):
        if self.demo:
            return
        import webbrowser
        item = self.tree.identify_row(event.y)
        if item:
            name = self.tree.item(item, 'values')[0].lstrip('@')
            webbrowser.open((f'https://www.youtube.com/channel/{name}' if name.startswith('UC') else f'https://www.youtube.com/@{name}') if self.platform.get() == 'youtube' else f'https://www.tiktok.com/@{name}' if self.platform.get() == 'tiktok' else f'https://www.instagram.com/{name}/')

    def poll(self):
        while not self.events.empty():
            event = self.events.get()
            if event.get('platform', self.platform.get()) != self.platform.get():
                continue
            kind = event.get('type')
            if kind == 'auth_url':
                import webbrowser
                from urllib.parse import urlparse
                parsed = urlparse(event.get('url', ''))
                if self.platform.get() == 'youtube' and parsed.scheme == 'https' and parsed.hostname == 'accounts.google.com':
                    webbrowser.open(event['url'])
                    self.status.set('Authorize YouTube in your browser. Choose your target channel, then return here.')
            elif kind == 'verified':
                self.identity.set(f'Verified: signed in as @{event["username"]}')
            elif kind == 'profile':
                name = event['username']
                target = self.target.get().strip().lstrip('@')
                if not (self.platform.get() == 'youtube' and re.fullmatch(r'UC[A-Za-z0-9_-]{22}', target)):
                    target = target.lower()
                self.history[f'{target}/{name}'] = {'status': event['status']}
                self.refresh_history()
            elif kind == 'progress':
                self.status.set(event['message'])
            elif kind in ('result', 'error'):
                action, was_busy = self.requests.pop(event['id'], ('', False))
                if was_busy:
                    self.set_busy(False)
                if kind == 'error':
                    if action == 'verify':
                        self.identity.set('Could not verify target account')
                    self.status.set(event['message'])
                    messagebox.showerror('Operation stopped', event['message'])
                else:
                    result = event.get('result')
                    if action == 'history':
                        self.history = result or {}
                        self.refresh_history()
                    elif action in ('stats', 'import_stats'):
                        self.show_metrics(result)
                        self.status.set(result['message'])
                    elif isinstance(result, dict) and 'profiles' in result:
                        self.show_profiles(result['profiles'])
                        self.save_profiles()
                        self.status.set(result.get('message', 'List loaded. Review your selection, then start.'))
                    elif isinstance(result, dict) and 'message' in result:
                        self.status.set(result['message'])
                    elif action == 'open':
                        self.status.set(f'Sign in to {self.platform.get().title()} as the target account in Chrome, then click “Verify account”.')
                        self.request('history', self.accounts(), busy=False)
                    elif action == 'verify':
                        self.status.set('Target account verified. Read a profile list or import a file.')
            elif kind == 'diagnostic':
                self.status.set(event['message'][:500])
            elif kind == 'exit':
                self.set_busy(False)
                self.identity.set('Browser connection closed')
                self.status.set('Browser connection closed. Click the Open button to reconnect. See the guide if the error persists.')
        self.root.after(100, self.poll)

    def close(self):
        if self.process and self.process.poll() is None:
            try:
                self.process.stdin.write(json.dumps({'id': 0, 'action': 'close'}) + '\n')
                self.process.stdin.flush()
            except (BrokenPipeError, OSError):
                pass
        self.root.destroy()


if __name__ == '__main__':
    root = tk.Tk()
    app = App(root)
    if '--smoke-test' in sys.argv:
        root.update()
        root.destroy()
        print('GUI created and updated.')
    else:
        root.mainloop()
