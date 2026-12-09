import {
  Client,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder,
  EmbedBuilder,
  PermissionFlagsBits,
  GuildMemberRoleManager,
  ChatInputCommandInteraction,
} from 'discord.js';
import http from 'http';

// --- YOUR TYPES & CONSTANTS ---
type GDLevel = {
  name: string;
  creator: string;
  id: string;
  difficulty: string;
  video: string;
  advisors: string;
  tags: string[];
};

type GDSettings = {
  editor_role: string | null;
  advisors: { name: string }[];
};

const GD_DIFFICULTIES = [
  { name: 'Auto', value: 'Auto' },
  { name: 'Easy', value: 'Easy' },
  { name: 'Normal', value: 'Normal' },
  { name: 'Hard', value: 'Hard' },
  { name: 'Harder', value: 'Harder' },
  { name: 'Insane', value: 'Insane' },
  { name: 'Demon', value: 'Demon' },
];

// --- IN-MEMORY DATA (Resets on bot restart) ---
const levels: GDLevel[] = [];
const settings: GDSettings = {
  editor_role: null,
  advisors: [],
};

// --- PERMISSION HELPER ---
function hasEditorAccess(interaction: ChatInputCommandInteraction): boolean {
  // Server Admins always have access (so you can set up the role initially)
  if (interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
    return true;
  }
  if (!settings.editor_role) return false;

  const roles = interaction.member?.roles;
  if (roles instanceof GuildMemberRoleManager) {
    return roles.cache.has(settings.editor_role);
  }
  return Array.isArray(roles) && roles.includes(settings.editor_role);
}

// --- DISCORD BOT SETUP ---
const client = new Client({ intents: [GatewayIntentBits.Guilds] });

const commands = [
  // Settings & Advisor Management
  new SlashCommandBuilder()
    .setName('set-editor-role')
    .setDescription('Set the role allowed to manage levels and advisors (Admin only)')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addRoleOption(opt =>
      opt.setName('role').setDescription('The editor role').setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName('add-advisor')
    .setDescription('Add an advisor to the settings list')
    .addStringOption(opt =>
      opt.setName('name').setDescription('Advisor name').setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName('remove-advisor')
    .setDescription('Remove an advisor from the settings list')
    .addStringOption(opt =>
      opt.setName('name').setDescription('Advisor name to remove').setRequired(true)
    ),

  // Level Management
  new SlashCommandBuilder()
    .setName('add-level')
    .setDescription('Submit a Geometry Dash level (Editor role only)')
    .addStringOption(opt => opt.setName('name').setDescription('Level name').setRequired(true))
    .addStringOption(opt => opt.setName('creator').setDescription('Creator name').setRequired(true))
    .addStringOption(opt => opt.setName('id').setDescription('Level ID').setRequired(true))
    .addStringOption(opt =>
      opt.setName('difficulty')
        .setDescription('Level difficulty')
        .setRequired(true)
        .addChoices(...GD_DIFFICULTIES)
    )
    .addStringOption(opt => opt.setName('video').setDescription('Showcase video URL').setRequired(false))
    .addStringOption(opt => opt.setName('advisors').setDescription('Advisors for this level').setRequired(false))
    .addStringOption(opt => opt.setName('tags').setDescription('Comma-separated tags').setRequired(false)),

  new SlashCommandBuilder()
    .setName('delete-level')
    .setDescription('Delete a level by its ID (Editor role only)')
    .addStringOption(opt => opt.setName('id').setDescription('Level ID to delete').setRequired(true)),

  // Public View Commands
  new SlashCommandBuilder()
    .setName('levels')
    .setDescription('View all submitted levels'),

  new SlashCommandBuilder()
    .setName('settings')
    .setDescription('View current editor role and advisors'),
];

client.once('ready', async () => {
  console.log(`Logged in as ${client.user?.tag}!`);
  const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN!);
  await rest.put(Routes.applicationCommands(client.user!.id), { body: commands });
});

client.on('interactionCreate', async interaction => {
  if (!interaction.isChatInputCommand()) return;

  // 1. SET EDITOR ROLE (Admin only)
  if (interaction.commandName === 'set-editor-role') {
    const role = interaction.options.getRole('role', true);
    settings.editor_role = role.id;
    await interaction.reply(`✅ Editor role set to **${role.name}** (<@&${role.id}>).`);
    return;
  }

  // 2. ADD ADVISOR (Editor role or Admin)
  if (interaction.commandName === 'add-advisor') {
    if (!hasEditorAccess(interaction)) {
      await interaction.reply({ content: '❌ You need the Editor role to use this command.', ephemeral: true });
      return;
    }
    const name = interaction.options.getString('name', true).trim();
    if (settings.advisors.some(a => a.name.toLowerCase() === name.toLowerCase())) {
      await interaction.reply({ content: `⚠️ **${name}** is already an advisor.`, ephemeral: true });
      return;
    }
    settings.advisors.push({ name });
    await interaction.reply(`✅ Added **${name}** to the advisors list.`);
    return;
  }

  // 3. REMOVE ADVISOR (Editor role or Admin)
  if (interaction.commandName === 'remove-advisor') {
    if (!hasEditorAccess(interaction)) {
      await interaction.reply({ content: '❌ You need the Editor role to use this command.', ephemeral: true });
      return;
    }
    const name = interaction.options.getString('name', true).trim();
    const index = settings.advisors.findIndex(a => a.name.toLowerCase() === name.toLowerCase());
    if (index === -1) {
      await interaction.reply({ content: `⚠️ Advisor **${name}** was not found.`, ephemeral: true });
      return;
    }
    const [removed] = settings.advisors.splice(index, 1);
    await interaction.reply(`🗑️ Removed **${removed.name}** from the advisors list.`);
    return;
  }

  // 4. ADD LEVEL (Editor role or Admin)
  if (interaction.commandName === 'add-level') {
    if (!hasEditorAccess(interaction)) {
      await interaction.reply({ content: '❌ You need the Editor role to add levels.', ephemeral: true });
      return;
    }

    const newLevel: GDLevel = {
      name: interaction.options.getString('name', true),
      creator: interaction.options.getString('creator', true),
      id: interaction.options.getString('id', true),
      difficulty: interaction.options.getString('difficulty', true),
      video: interaction.options.getString('video') || 'None',
      advisors: interaction.options.getString('advisors') || 'None',
      tags: interaction.options.getString('tags')?.split(',').map(t => t.trim()).filter(Boolean) || [],
    };

    levels.push(newLevel);

    const embed = new EmbedBuilder()
      .setTitle(`Added: ${newLevel.name} (${newLevel.id})`)
      .addFields(
        { name: 'Creator', value: newLevel.creator, inline: true },
        { name: 'Difficulty', value: newLevel.difficulty, inline: true },
        { name: 'Advisors', value: newLevel.advisors, inline: true },
        { name: 'Tags', value: newLevel.tags.length ? newLevel.tags.join(', ') : 'None' },
        { name: 'Video', value: newLevel.video }
      )
      .setColor(0x00AE86);

    await interaction.reply({ embeds: [embed] });
    return;
  }

  // 5. DELETE LEVEL (Editor role or Admin)
  if (interaction.commandName === 'delete-level') {
    if (!hasEditorAccess(interaction)) {
      await interaction.reply({ content: '❌ You need the Editor role to delete levels.', ephemeral: true });
      return;
    }

    const id = interaction.options.getString('id', true).trim();
    const index = levels.findIndex(l => l.id === id);
    if (index === -1) {
      await interaction.reply({ content: `⚠️ No level found with ID \`${id}\`.`, ephemeral: true });
      return;
    }

    const [deleted] = levels.splice(index, 1);
    await interaction.reply(`🗑️ Deleted level **${deleted.name}** (\`${deleted.id}\`).`);
    return;
  }

  // 6. VIEW LEVELS (Everyone)
  if (interaction.commandName === 'levels') {
    if (levels.length === 0) {
      await interaction.reply('No levels added yet!');
      return;
    }
    const list = levels.map(l => `• **${l.name}** by ${l.creator} (${l.difficulty}) — ID: \`${l.id}\``).join('\n');
    await interaction.reply(list);
    return;
  }

  // 7. VIEW SETTINGS (Everyone)
  if (interaction.commandName === 'settings') {
    const roleDisplay = settings.editor_role ? `<@&${settings.editor_role}>` : 'Not set';
    const advisorDisplay = settings.advisors.length
      ? settings.advisors.map(a => `• ${a.name}`).join('\n')
      : 'None';

    const embed = new EmbedBuilder()
      .setTitle('Geometry Dash Bot Settings')
      .addFields(
        { name: 'Editor Role', value: roleDisplay },
        { name: 'Advisors', value: advisorDisplay }
      )
      .setColor(0x5865F2);

    await interaction.reply({ embeds: [embed] });
  }
});

// Keep-alive HTTP server for free hosting platforms
http.createServer((_, res) => res.end('Bot is online!')).listen(process.env.PORT || 3000);

client.login(process.env.DISCORD_TOKEN);
