/** Discord, as a normal bot account made in the Discord Developer Portal. Never a person's own account. */
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, Client, EmbedBuilder, Events, GatewayIntentBits, MessageFlags, PermissionFlagsBits as F, type ButtonInteraction, type GuildMember, type Message } from "discord.js";
import { db } from "../db/client.js";
import { once } from "../core/bus.js";
import { log, redact } from "../core/log.js";
import type { Card, ChatRole } from "../core/types.js";
import type { Hooks, Link } from "./base.js";

export interface DiscordMeta { guild: string; chat?: string; notify?: string; clips?: string; tickets?: string; staff?: string }
export interface RoleRow { id: string; label: string }
const QUIET = { parse: [] as never[] };                                         // @everyone in a viewer's message stays plain text

export class Discord implements Link {
  platform = "discord" as const;
  private c: Client;
  constructor(private ws: string, private token: string, private meta: DiscordMeta, private h: Hooks, api?: string) { this.c = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent], allowedMentions: QUIET, ...(api ? { rest: { api } } : {}) }); }
  async start() {
    this.h.status("connecting");
    this.c.on(Events.ClientReady, () => { const g = this.c.guilds.cache.get(this.meta.guild); g ? this.h.status("on", g.name) : this.h.status("error", "The bot isn't in that Discord server. Invite it first."); });
    this.c.on(Events.MessageCreate, m => this.heard(m));
    this.c.on(Events.InteractionCreate, i => { if (i.isButton() && i.guildId === this.meta.guild) this.button(i).catch(e => log(this.ws, "warn", "discord", e)); });
    this.c.on(Events.Error, e => this.h.status("error", redact(e)));
    this.c.on(Events.Invalidated, () => this.h.status("error", "Discord ended the connection. Check the bot token."));
    try { await this.c.login(this.token); }
    catch (e) { this.h.status("error", /disallowed intents/i.test(String(e)) ? "Switch on Message Content Intent for the bot in the Discord Developer Portal." : /token/i.test(String(e)) ? "That bot token isn't valid." : redact(e)); }
  }
  async stop() { await this.c.destroy(); }
  private role(m: GuildMember | null, owner: string): ChatRole {
    if (!m) return "everyone";
    if (m.id === owner) return "owner";
    return (this.meta.staff && m.roles.cache.has(this.meta.staff)) || m.permissions.has(F.ManageMessages) ? "moderator" : m.premiumSince ? "subscriber" : "everyone";
  }
  private heard(m: Message) {
    if (m.guildId !== this.meta.guild || m.author.bot || m.webhookId || m.system || !m.content || !m.guild) return;
    this.h.message({ ws: this.ws, platform: "discord", id: m.id, channel: m.channelId, uid: m.author.id, name: m.member?.displayName ?? m.author.username, text: m.cleanContent, role: this.role(m.member, m.guild.ownerId), at: m.createdTimestamp });
  }
  /** Only a channel of the connected server: an id from anywhere else is refused. */
  private async room(id?: string) {
    const x = id ? await this.c.channels.fetch(id).catch(() => null) : null;
    if (!x || !x.isTextBased() || x.isDMBased() || !("guildId" in x) || x.guildId !== this.meta.guild) throw new Error("That Discord channel wasn't found. Pick one on the Discord page.");
    return x;
  }
  async send(text: string, to?: { channel?: string; card?: Card }) {
    const id = to?.channel === "notify" ? this.meta.notify : to?.channel === "clips" ? this.meta.clips : to?.channel ?? this.meta.chat, room = await this.room(id), c = to?.card;
    const e = c ? new EmbedBuilder().setTitle(c.title.slice(0, 250) || "SuluBot").setColor(c.color ?? 0xff8b33) : null;
    if (e && c?.text) e.setDescription(c.text.slice(0, 2000));
    if (e && c?.url) e.setURL(c.url);
    if (e && c?.image) e.setImage(c.image);
    if (e && c?.fields) e.addFields(c.fields.slice(0, 10).map(f => ({ name: f.name.slice(0, 200), value: f.value.slice(0, 900) || "-", inline: true })));
    await room.send({ ...(text ? { content: text.slice(0, 1900) } : {}), ...(e ? { embeds: [e] } : {}), allowedMentions: QUIET });
  }
  async remove(m: { id: string; channel: string }) { await (await this.room(m.channel)).messages.delete(m.id); }
  private async member(uid: string) { return (await this.c.guilds.fetch(this.meta.guild)).members.fetch(uid); }
  async timeout(uid: string, seconds: number, reason: string) { await (await this.member(uid)).timeout(Math.min(2419200, seconds) * 1000, reason.slice(0, 200)); }
  async ban(uid: string, reason: string) { await (await this.c.guilds.fetch(this.meta.guild)).members.ban(uid, { reason: reason.slice(0, 200) }); }

  async ticketPanel(channel: string) {
    const b = new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId("sb:ticket").setLabel("Open a ticket").setStyle(ButtonStyle.Primary));
    await (await this.room(channel)).send({ embeds: [new EmbedBuilder().setTitle("Need help?").setDescription("Press the button. Only you and the team can see your ticket.").setColor(0x5865f2)], components: [b] });
  }
  async menu(id: string) {
    const m = await db.roleMenu.findFirst({ where: { id, ws: this.ws } }); if (!m) return;
    const roles = (m.roles as unknown as RoleRow[]).slice(0, 25), g = await this.c.guilds.fetch(this.meta.guild), rows: ActionRowBuilder<ButtonBuilder>[] = [];
    for (const r of roles) if (!this.safeRole(await g.roles.fetch(r.id))) throw new Error(`"${r.label}" can't be given out: it has moderator rights, or it sits above the bot's own role.`);
    for (let i = 0; i < roles.length; i += 5) rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(roles.slice(i, i + 5).map(r => new ButtonBuilder().setCustomId(`sb:role:${m.id}:${r.id}`).setLabel(r.label.slice(0, 80)).setStyle(ButtonStyle.Secondary))));
    const sent = await (await this.room(m.channelId)).send({ embeds: [new EmbedBuilder().setTitle(m.title.slice(0, 250)).setDescription("Press a button to get a role. Press it again to give it back.").setColor(0x5865f2)], components: rows });
    await db.roleMenu.update({ where: { id: m.id }, data: { messageId: sent.id } });
  }
  /** A role anyone may take must not carry any power over the server. */
  private safeRole(r: { managed: boolean; id: string; permissions: { any(p: bigint[]): boolean }; editable: boolean } | null) {
    return !!r && !r.managed && r.id !== this.meta.guild && r.editable && !r.permissions.any([F.Administrator, F.ManageGuild, F.ManageRoles, F.ManageChannels, F.ManageMessages, F.ManageWebhooks, F.BanMembers, F.KickMembers, F.ModerateMembers, F.MentionEveryone]);
  }
  private async button(i: ButtonInteraction) {
    const g = i.guild, m = i.member as GuildMember, only = (content: string) => i.editReply({ content });
    if (!g || !i.customId.startsWith("sb:")) return;
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    if (i.customId.startsWith("sb:role:")) {
      const [, , menu, role] = i.customId.split(":"), row = await db.roleMenu.findFirst({ where: { id: menu!, ws: this.ws } });
      const r = (row?.roles as unknown as RoleRow[] | undefined)?.some(x => x.id === role) ? await g.roles.fetch(role!) : null;
      if (!r || !this.safeRole(r)) return only("That role isn't offered any more.");
      const has = m.roles.cache.has(r.id);
      await (has ? m.roles.remove(r.id) : m.roles.add(r.id));
      return only(has ? `${r.name} removed.` : `You now have ${r.name}.`);
    }
    if (i.customId === "sb:ticket") {
      const had = await db.ticket.findFirst({ where: { ws: this.ws, guild: g.id, userId: m.id, status: "open" } });
      if (had) return only(`You already have an open ticket: <#${had.channel}>`);
      if (!await once(30, "ticket", this.ws, m.id)) return only("Wait a moment, then try again.");
      const ch = await g.channels.create({ name: `ticket-${m.user.username}`.slice(0, 90), type: ChannelType.GuildText, ...(this.meta.tickets ? { parent: this.meta.tickets } : {}), permissionOverwrites: [
        { id: g.id, deny: [F.ViewChannel] }, { id: m.id, allow: [F.ViewChannel, F.SendMessages, F.ReadMessageHistory, F.AttachFiles] }, { id: this.c.user!.id, allow: [F.ViewChannel, F.SendMessages, F.ManageChannels, F.ReadMessageHistory] },
        ...(this.meta.staff ? [{ id: this.meta.staff, allow: [F.ViewChannel, F.SendMessages, F.ReadMessageHistory] }] : [])] });
      await db.ticket.create({ data: { ws: this.ws, guild: g.id, channel: ch.id, userId: m.id, name: m.displayName } });
      await ch.send({ content: `<@${m.id}> tell us what's wrong. Someone will answer here.`, allowedMentions: { users: [m.id] }, components: [new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId("sb:close").setLabel("Close ticket").setStyle(ButtonStyle.Danger))] });
      return only(`Your ticket: <#${ch.id}>`);
    }
    if (i.customId === "sb:close") {
      const t = await db.ticket.findFirst({ where: { ws: this.ws, channel: i.channelId } });
      if (!t) return only("This isn't a ticket.");
      if (t.userId !== m.id && this.role(m, g.ownerId) === "everyone") return only("Only the team or the person who opened it can close it.");
      await db.ticket.update({ where: { id: t.id }, data: { status: "closed", closedAt: new Date() } });
      await only("Closed. This channel is locked now; the team can delete it.");                 // kept, so nothing said here is lost
      const ch = i.channel; if (ch && "permissionOverwrites" in ch) await ch.permissionOverwrites.edit(t.userId, { SendMessages: false });
    }
  }
}
